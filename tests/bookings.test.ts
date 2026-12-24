import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { openLocal, type Db } from "@/db";
import { bookings, emails, roomTypes } from "@/db/schema";
import { attachOrder, availability, cancelBooking, confirmPayment, createBooking, finishCancellation, releaseHold } from "@/lib/bookings";
import { stayProblem } from "@/lib/dates";

let db: Db;
const now = new Date("2027-01-01T06:00:00Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const stay = {
  roomTypeId: "deluxe-balcony", checkIn: "2027-03-10", checkOut: "2027-03-12", rooms: 1, guests: 2,
  guestName: "Test <Guest>", email: "guest@example.com", phone: "+919999999999",
};
const free = async (checkIn: string, checkOut: string, at = now) =>
  (await availability(db, { checkIn, checkOut }, at)).find((a) => a.room.id === stay.roomTypeId)!.free;
async function hold(order: string, at = now, over = {}) {
  const booking = await createBooking(db, { ...stay, ...over }, "web", at);
  await attachOrder(db, booking.id, order, "demo");
  return booking;
}

// One in-memory database, emptied before each test: starting a new one each time is slow.
beforeAll(async () => {
  process.env.HOTEL_EMAIL = "reception@example.com";
  db = await openLocal();
});
beforeEach(async () => {
  await db.delete(emails);
  await db.delete(bookings);
  await db.update(roomTypes).set({ inventory: 1 });
});

test("price comes from the server: nights × rooms × rate", async () => {
  await db.update(roomTypes).set({ inventory: 2 }).where(eq(roomTypes.id, stay.roomTypeId));
  expect((await hold("o1", now, { rooms: 2 })).totalPaise).toBe(300000 * 2 * 2);
});

test("only one of two simultaneous guests gets the last room", async () => {
  const results = await Promise.allSettled([hold("o1"), hold("o2")]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
});

test("a stay blocks its nights but not the checkout day", async () => {
  await hold("o1");
  expect(await free("2027-03-11", "2027-03-13")).toBe(0);
  expect(await free("2027-03-12", "2027-03-13")).toBe(1);
  expect(await free("2027-03-08", "2027-03-10")).toBe(1);
});

test("availability uses the busiest night, not the sum of bookings", async () => {
  await db.update(roomTypes).set({ inventory: 2 }).where(eq(roomTypes.id, stay.roomTypeId));
  await hold("o1", now, { checkIn: "2027-03-10", checkOut: "2027-03-11" });
  await hold("o2", now, { checkIn: "2027-03-11", checkOut: "2027-03-12" });
  expect(await free("2027-03-10", "2027-03-12")).toBe(1);
});

test("holds end by themselves or when released", async () => {
  const b = await hold("o1");
  expect(await free(stay.checkIn, stay.checkOut, later(14))).toBe(0);
  expect(await free(stay.checkIn, stay.checkOut, later(16))).toBe(1);
  await releaseHold(db, b.token, later(1));
  expect(await free(stay.checkIn, stay.checkOut, later(2))).toBe(1);
});

test("too many guests is refused", async () => {
  await expect(hold("o1", now, { guests: 3 })).rejects.toThrow(/sleeps up to 2/);
});

test("reporting a payment twice confirms once and queues each email once", async () => {
  await hold("o1");
  await Promise.all([confirmPayment(db, "o1", "p1", later(1)), confirmPayment(db, "o1", "p1", later(1))]);
  const [b] = await db.select().from(bookings);
  expect(b.status).toBe("confirmed");
  const sent = await db.select().from(emails);
  expect(sent.map((e) => e.kind).sort()).toEqual(["guest-confirmed", "staff-confirmed"]);
  expect(sent[0].html).toContain("Test &lt;Guest&gt;");
});

test("late payment still confirms if the room is free, else is marked for refund", async () => {
  await hold("o1");
  expect((await confirmPayment(db, "o1", "p1", later(20)))?.status).toBe("confirmed");
  await hold("o2", now, { checkIn: "2027-04-01", checkOut: "2027-04-02" });
  await hold("o3", later(20), { checkIn: "2027-04-01", checkOut: "2027-04-02" });
  await confirmPayment(db, "o3", "p3", later(21));
  expect((await confirmPayment(db, "o2", "p2", later(22)))?.status).toBe("needs_refund");
});

test("cancelling frees the room, and a refund runs once", async () => {
  const b = await hold("o1");
  await confirmPayment(db, "o1", "p1", later(1));
  await cancelBooking(db, b.id, true);
  await expect(cancelBooking(db, b.id, true)).rejects.toThrow();
  await finishCancellation(db, b.id, "failed");
  await cancelBooking(db, b.id, true); // a failed refund can be retried
  expect((await finishCancellation(db, b.id, { id: "r1" })).refundStatus).toBe("done");
  expect(await free(stay.checkIn, stay.checkOut)).toBe(1);
  const mail = (await db.select().from(emails)).find((e) => e.kind === "guest-cancelled");
  expect(mail?.text).toContain("₹6,000");
});

test("stay dates are checked against the date in Srinagar", () => {
  const lateEvening = new Date("2027-01-01T20:00:00Z"); // already 2 January at the hotel
  expect(stayProblem("2027-01-01", "2027-01-03", lateEvening)).toMatch(/past/);
  expect(stayProblem("2027-01-02", "2027-01-03", lateEvening)).toBeNull();
  expect(stayProblem("2027-01-05", "2027-01-05", now)).toMatch(/after/);
  expect(stayProblem("2027-02-30", "2027-03-02", now)).toMatch(/Choose/);
  expect(stayProblem("2027-01-05", "2027-03-05", now)).toMatch(/call/);
});
