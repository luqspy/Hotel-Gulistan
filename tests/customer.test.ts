import { beforeAll, expect, test, vi } from "vitest";
import { openLocal, type Db } from "@/db";
import { roomTypes } from "@/db/schema";
import { addPayment, confirmPayment, createWebBooking } from "@/lib/bookings";
import { createCode, createSession, customerFor, opensBooking, redeemCode } from "@/lib/customer";

vi.mock("next/headers", () => ({}));

let db: Db;
const email = "guest@example.com";
const now = new Date("2027-01-01T06:00:00Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const wrong = (code: string) => (code === "00000000" ? "11111111" : "00000000");

beforeAll(async () => {
  db = await openLocal();
  const [room] = await db.select().from(roomTypes).orderBy(roomTypes.sort).limit(1);
  const book = (who: string, checkIn: string, checkOut: string) => createWebBooking(db, { rooms: [{ typeId: room.id, adults: 1, children: 0, bedding: false, dining: false }], checkIn, checkOut, guestName: "Guest", email: who, plan: "full", expectedPaise: room.pricePaise }, now);
  const paid = await book(email, "2027-04-10", "2027-04-11");
  await addPayment(db, paid.id, { kind: "full", amountPaise: paid.totalPaise, orderId: "paid" });
  await confirmPayment(db, "paid", "pay_1", now);
  const unpaid = await book("unpaid@example.com", "2027-04-12", "2027-04-13");
  await addPayment(db, unpaid.id, { kind: "full", amountPaise: unpaid.totalPaise, orderId: "unpaid" });
});

test("a code works once, only for its own address, and only for ten minutes", async () => {
  expect(await createCode(db, "stranger@example.com", "laptop", now)).toBeNull();
  const code = (await createCode(db, email, "laptop", now))!;
  expect(code).toMatch(/^\d{8}$/);
  expect(await redeemCode(db, "stranger@example.com", "laptop", code, now)).toBeNull();
  expect(await redeemCode(db, email, "laptop", code, later(11))).toBeNull();
  const tries = await Promise.all([redeemCode(db, email, "laptop", code, now), redeemCode(db, email, "laptop", code, now)]);
  expect(tries.filter(Boolean)).toHaveLength(1);
  expect(await redeemCode(db, email, "laptop", code, now)).toBeNull();
});

test("five wrong guesses kill the code, and a new code replaces the old one", async () => {
  const first = (await createCode(db, email, "laptop", now))!;
  await Promise.all(Array.from({ length: 5 }, () => redeemCode(db, email, "laptop", wrong(first), now)));
  expect(await redeemCode(db, email, "laptop", first, now)).toBeNull();
  const second = (await createCode(db, email, "laptop", now))!;
  expect((await redeemCode(db, email, "laptop", second, now))?.email).toBe(email);
});

test("sessions end, and a single-booking session opens nothing else", async () => {
  const [room] = await db.select().from(roomTypes).orderBy(roomTypes.sort).limit(1);
  const booking = await createWebBooking(db, { rooms: [{ typeId: room.id, adults: 1, children: 0, bedding: false, dining: false }], checkIn: "2027-03-10", checkOut: "2027-03-11", guestName: "Guest", email, plan: "full", expectedPaise: room.pricePaise }, now);
  const full = await createSession(db, booking.customerId!, null, now);
  expect((await customerFor(db, full, now))?.email).toBe(email);
  expect(await customerFor(db, full, later(8 * 24 * 60))).toBeNull();
  expect(await customerFor(db, "made-up", now)).toBeNull();

  const single = await createSession(db, booking.customerId!, booking.id, now);
  expect(await opensBooking(db, single, booking.id, now)).toBe(true);
  expect(await opensBooking(db, single, crypto.randomUUID(), now)).toBe(false);
  expect(await customerFor(db, single, now)).toBeNull();
});

test("an unpaid hold is not enough to be sent a code", async () => {
  expect(await createCode(db, "unpaid@example.com", "laptop", now)).toBeNull();
});

test("a stranger can neither replace nor use up a guest's code", async () => {
  const code = (await createCode(db, email, "laptop", now))!;
  await createCode(db, email, "stranger's laptop", now);
  await Promise.all(Array.from({ length: 6 }, () => redeemCode(db, email, "stranger's laptop", wrong(code), now)));
  expect(await redeemCode(db, email, "stranger's laptop", code, now)).toBeNull();
  expect((await redeemCode(db, email, "laptop", code, now))?.email).toBe(email);
});
