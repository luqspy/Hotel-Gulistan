import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { openLocal, type Db } from "@/db";
import { bookedRooms, bookings, coupons, customers, emails, extras, payments, rooms, roomTypes, sales, type RoomType } from "@/db/schema";
import {
  addPayment, cancelBooking, claimRefund, confirmPayment, createStaffBooking, createWebBooking, findByToken,
  finishRefund, firstPayment, moveRoom, quote, releaseHold, type WebBooking,
} from "@/lib/bookings";
import { stayProblem } from "@/lib/dates";
import { availability, freeRooms } from "@/lib/catalogue";
import { nightly, peopleProblem, priceStay, type Choice } from "@/lib/pricing";
import { salesByDay, taxOf, unpriced } from "@/lib/sales";
import { keptOf, refundShare, shareOf } from "@/lib/refunds";

let db: Db;
let roomId: string;
let types: RoomType[];
const now = new Date("2027-01-01T06:00:00Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const stay = { checkIn: "2027-03-10", checkOut: "2027-03-12" }; // two nights at ₹3,000
const free = async (checkIn: string, checkOut: string, at = now) =>
  (await freeRooms(db, { checkIn, checkOut }, at)).some((r) => r.id === roomId);

const pick = (n = 0, over: Partial<Choice> = {}): Choice => ({ typeId: types[n].id, adults: 2, children: 0, bedding: false, ...over });
const priceOf = (list: Choice[]) => list.map((c) => nightly(types.find((t) => t.id === c.typeId)!, c, { beddingPaise: 80000 }));
const guest = (over: Partial<WebBooking> = {}): WebBooking => {
  const input = { rooms: [pick()], ...stay, guestName: "Test <Guest>", email: "guest@example.com", phone: "+91 99999 99999", plan: "full" as const, ...over };
  return { ...input, expectedPaise: over.expectedPaise ?? priceStay(priceOf(input.rooms), input).totalPaise };
};
async function hold(order: string, at = now, over: Partial<WebBooking> = {}) {
  const booking = await createWebBooking(db, guest(over), at);
  await addPayment(db, booking.id, { ...firstPayment(booking), orderId: order });
  return booking;
}
const addCoupon = (over: Partial<typeof coupons.$inferInsert> = {}) => db.insert(coupons).values({ code: "WINTER", kind: "percent", value: 10, ...over });
const statusOf = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0].status;

// One in-memory database, emptied before each test: starting a new one each time is slow.
beforeAll(async () => {
  process.env.HOTEL_EMAIL = "reception@example.com";
  db = await openLocal();
  types = await db.select().from(roomTypes).orderBy(roomTypes.sort);
  roomId = (await db.select().from(rooms).where(eq(rooms.number, "S1")))[0].id;
});
async function clear() {
  await db.update(coupons).set({ bookingId: null }); // Coupons and bookings point at each other.
  for (const table of [emails, payments, bookedRooms, bookings, coupons, customers]) await db.delete(table);
}
beforeEach(clear);

test("the server sets the price, and refuses one that doesn't match what the guest saw", async () => {
  expect((await hold("o1")).totalPaise).toBe(600000);
  await expect(hold("o2", now, { checkIn: "2027-05-01", checkOut: "2027-05-02", expectedPaise: 100 })).rejects.toThrow(/price has changed/);
});

test("only one of several simultaneous guests gets the room", async () => {
  const results = await Promise.allSettled([hold("o1"), hold("o2"), hold("o3", now, { checkIn: "2027-03-11", checkOut: "2027-03-13" })]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

test("the database itself refuses an overlapping booking", async () => {
  const { id, ...copy } = await hold("o1");
  const insert = async (over: object) => {
    const [b] = await db.insert(bookings).values({ ...copy, token: crypto.randomUUID(), reference: crypto.randomUUID(), ...over }).returning();
    await db.insert(bookedRooms).values({ bookingId: b.id, roomId, typeId: types[0].id, checkIn: b.checkIn, checkOut: b.checkOut, status: "expired" }); // The trigger corrects this.
    return b;
  };
  await expect(insert({ checkIn: "2027-03-11", checkOut: "2027-03-14" })).rejects.toMatchObject({ cause: { code: "23P01" } });
  await insert({ checkIn: "2027-03-12", checkOut: "2027-03-14" }); // arriving on check-out day is fine
  const cancelled = await insert({ status: "cancelled" });
  await expect(db.update(bookings).set({ status: "confirmed" }).where(eq(bookings.id, cancelled.id))).rejects.toMatchObject({ cause: { code: "23P01" } });
  expect(id).toBeTruthy();
});

test("a stay blocks its nights but not the check-out day, and only its own room", async () => {
  await hold("o1");
  expect(await free("2027-03-11", "2027-03-13")).toBe(false);
  expect(await free("2027-03-12", "2027-03-13")).toBe(true);
  expect(await free("2027-03-08", "2027-03-10")).toBe(true);
  expect((await freeRooms(db, stay, now)).map((r) => r.number)).toEqual(["S2", "S3", "S4"]);
});

test("holds end by themselves or when released, and the room can be booked again", async () => {
  const first = await hold("o1");
  expect(await free(stay.checkIn, stay.checkOut, later(14))).toBe(false);
  expect(await free(stay.checkIn, stay.checkOut, later(16))).toBe(true);
  const second = await hold("o2", later(16));
  expect(await statusOf(first.id)).toBe("expired");
  await releaseHold(db, second.token);
  await hold("o3", later(17));
});

test("too many guests is refused", async () => {
  await expect(hold("o1", now, { rooms: [pick(0, { adults: 3 })] })).rejects.toThrow(/sleeps 2 adults and 1 child/);
});

test("reporting a payment twice confirms once and queues each email once", async () => {
  await hold("o1");
  await Promise.all([confirmPayment(db, "o1", "p1", later(1)), confirmPayment(db, "o1", "p1", later(1))]);
  expect((await db.select().from(bookings))[0].status).toBe("confirmed");
  const sent = await db.select().from(emails);
  expect(sent.map((e) => e.kind).sort()).toEqual(["guest-confirmed", "staff-confirmed"]);
  expect(sent[0].html).toContain("Test &lt;Guest&gt;");
});

test("Reserve Now takes 30% first and the rest later, exactly once", async () => {
  const b = await hold("o1", now, { plan: "advance" });
  expect(firstPayment(b)).toEqual({ kind: "advance", amountPaise: 180000 });
  await confirmPayment(db, "o1", "p1", later(1));
  expect(await findByToken(db, b.token)).toMatchObject({ paidPaise: 180000, balancePaise: 420000, booking: { status: "confirmed" } });
  for (const orderId of ["b1", "b2"]) await addPayment(db, b.id, { kind: "balance", amountPaise: 420000, orderId });
  expect((await confirmPayment(db, "b1", "p2", later(2)))?.status).toBe("paid");
  expect((await confirmPayment(db, "b2", "p3", later(3)))?.status).toBe("refund_due"); // paid twice
  expect((await findByToken(db, b.token))?.balancePaise).toBe(0);
  const mail = await db.select().from(emails);
  expect(mail.find((e) => e.kind === "guest-confirmed")?.text).toContain("Still to pay: ₹4,200");
  expect(mail.find((e) => e.kind === "guest-balance")?.text).toContain("Paid: ₹6,000");
});

test("a late payment still confirms if the room is free, else is owed back", async () => {
  const b = await hold("o1");
  await releaseHold(db, b.token);
  expect((await confirmPayment(db, "o1", "p1", later(20)))?.status).toBe("paid");
  expect(await statusOf(b.id)).toBe("confirmed");

  const april = { checkIn: "2027-04-01", checkOut: "2027-04-02" };
  await hold("o2", now, april);
  await hold("o3", later(20), april);
  await confirmPayment(db, "o3", "p3", later(21));
  expect((await confirmPayment(db, "o2", "p2", later(22)))?.status).toBe("refund_due");
});

test("a late payment wins over someone else's finished, unpaid hold", async () => {
  const first = await hold("o1");
  const second = await hold("o2", later(20));
  expect((await confirmPayment(db, "o1", "p1", later(40)))?.status).toBe("paid");
  expect([await statusOf(first.id), await statusOf(second.id)]).toEqual(["confirmed", "expired"]);
});

test("cancelling frees the room and refunds every payment once", async () => {
  const b = await hold("o1", now, { plan: "advance" });
  await confirmPayment(db, "o1", "p1", later(1));
  await addPayment(db, b.id, { kind: "balance", amountPaise: 420000, orderId: "o2" });
  await confirmPayment(db, "o2", "p2", later(2));
  const owed = await cancelBooking(db, b.id, 100);
  expect(owed.map((p) => p.amountPaise).sort()).toEqual([180000, 420000]);
  await expect(cancelBooking(db, b.id, 100)).rejects.toThrow();
  await claimRefund(db, owed[0].id);
  await expect(claimRefund(db, owed[0].id)).rejects.toThrow();
  await finishRefund(db, owed[0].id, { id: null, done: false, failed: true });
  await claimRefund(db, owed[0].id); // a failed refund can be retried
  await finishRefund(db, owed[0].id, { id: "r1", done: true });
  await expect(claimRefund(db, owed[0].id)).rejects.toThrow();
  expect(await free(stay.checkIn, stay.checkOut)).toBe(true);
});

test("the refund rule changes at exactly 48 and 24 hours before check-in closes at midnight in Srinagar", () => {
  const at = (iso: string) => refundShare("2027-03-10", new Date(iso));
  expect(at("2027-03-09T00:00:00+05:30")).toBe(100);
  expect(at("2027-03-09T00:00:01+05:30")).toBe(50);
  expect(at("2027-03-10T00:00:00+05:30")).toBe(50);
  expect(at("2027-03-10T00:00:01+05:30")).toBe(30);
  expect(at("2027-03-12T10:00:00+05:30")).toBe(30);
});

test("a share is never under ₹1 or over what was paid", () => {
  expect([shareOf(90001, 50), shareOf(150, 30), shareOf(100, 30), shareOf(90000, 100)]).toEqual([45001, 100, 100, 90000]);
});

test("a part refund is taken from every payment, and survives a retry", async () => {
  const b = await hold("o1", now, { plan: "advance" });
  await confirmPayment(db, "o1", "p1", later(1));
  await addPayment(db, b.id, { kind: "balance", amountPaise: 420000, orderId: "o2" });
  await confirmPayment(db, "o2", "p2", later(2));
  const owed = await cancelBooking(db, b.id, 30);
  expect(owed.map((p) => p.refundPaise)).toEqual([54000, 126000]);
  await claimRefund(db, owed[0].id);
  await finishRefund(db, owed[0].id, { id: "r1", done: false, failed: true });
  const again = await claimRefund(db, owed[0].id, 100); // the amount was settled when it was cancelled
  expect([again.refundPaise, again.refundId]).toEqual([54000, "r1"]);
  await finishRefund(db, owed[0].id, { id: "r2", done: true });
  const found = (await findByToken(db, b.token))!;
  expect(found.payments.map(keptOf)).toEqual([126000, 294000]);
  const [letter] = (await db.select().from(emails).where(eq(emails.bookingId, b.id))).filter((e) => e.kind.startsWith("guest-refunded"));
  expect(letter.text).toContain("₹540 of your ₹1,800");
  await expect(db.update(payments).set({ refundPaise: 999999 }).where(eq(payments.id, owed[0].id))).rejects.toThrow();
});

test("a payment on a live booking can't be refunded without cancelling", async () => {
  await hold("o1");
  const paid = await confirmPayment(db, "o1", "p1", later(1));
  await expect(claimRefund(db, paid!.id)).rejects.toThrow();
});

test("coupons: percent with a cap, fixed amount, and the 30% taken after the discount", async () => {
  await addCoupon({ maxDiscountPaise: 50000 });
  await addCoupon({ code: "FLAT", kind: "fixed", value: 100000 });
  expect((await quote(db, [pick()], stay, " winter ", now)).totalPaise).toBe(550000);
  expect((await quote(db, [pick()], stay, "FLAT", now)).totalPaise).toBe(500000);
  const b = await hold("o1", now, { plan: "advance", couponCode: "flat", expectedPaise: 500000 });
  expect(b).toMatchObject({ couponCode: "FLAT", discountPaise: 100000, totalPaise: 500000 });
  expect(firstPayment(b).amountPaise).toBe(150000);
});

test("coupons that don't apply are refused", async () => {
  await addCoupon({ code: "OLD", expiresOn: "2026-12-31" });
  await addCoupon({ code: "TODAY", expiresOn: "2027-01-01" });
  await addCoupon({ code: "OFF", active: false });
  await addCoupon({ code: "BIG", minPaise: 700000 });
  await addCoupon({ code: "ALL", value: 100 });
  const reason = (code: string) => quote(db, [pick()], stay, code, now).then(() => "ok", (e: Error) => e.message);
  expect(await reason("OLD")).toMatch(/expired/);
  expect(await reason("TODAY")).toBe("ok");
  expect(await reason("OFF")).toMatch(/isn't valid/);
  expect(await reason("NOPE")).toMatch(/isn't valid/);
  expect(await reason("BIG")).toMatch(/₹7,000/);
  expect(await reason("ALL")).toMatch(/whole stay/);
});

test("coupon limits hold for simultaneous guests in different rooms", async () => {
  await addCoupon({ usageLimit: 1 });
  const results = await Promise.allSettled(types.map((t, i) => {
    const total = Math.round(t.pricePaise * 2 * 0.9);
    return createWebBooking(db, guest({ rooms: [pick(i)], email: `g${i}@example.com`, phone: `990000000${i}`, couponCode: "WINTER", expectedPaise: total }), now);
  }));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

test("the per-customer limit follows the email or the phone number", async () => {
  await addCoupon({ perCustomerLimit: 1 });
  const again = (i: number, over: Partial<WebBooking>) =>
    hold(`c${i}`, now, { checkIn: `2027-06-0${i}`, checkOut: `2027-06-0${i + 1}`, couponCode: "WINTER", expectedPaise: 270000, ...over });
  const first = await again(1, {});
  // The same browser can't hold a second one. Somebody else's unpaid hold in this guest's name doesn't count.
  await expect(createWebBooking(db, guest({ checkIn: "2027-06-08", checkOut: "2027-06-09", couponCode: "WINTER", expectedPaise: 270000 }), now, [first.id])).rejects.toThrow(/can't be used/);
  await again(6, {});
  expect((await confirmPayment(db, "c1", "p1", later(1)))?.status).toBe("paid");
  expect((await confirmPayment(db, "c6", "p6", later(2)))?.status).toBe("refund_due"); // the limit holds when both are paid
  await expect(again(2, { email: "GUEST@example.com", phone: "9000000000" })).rejects.toThrow(/can't be used/);
  await expect(again(3, { email: "new@example.com", phone: "099999-99999" })).rejects.toThrow(/can't be used/);
  await again(4, { email: "new@example.com", phone: "9000000000" });
});

test.each([true, false])("an expired hold can't be paid late to get round a coupon limit (released: %s)", async (released) => {
  await addCoupon({ usageLimit: 1 });
  await hold("o1", now, { couponCode: "WINTER", expectedPaise: 540000 });
  await hold("o2", later(20), { checkIn: "2027-07-01", checkOut: "2027-07-02", couponCode: "WINTER", expectedPaise: 270000 });
  if (released) await releaseHold(db, (await db.select().from(bookings).where(eq(bookings.totalPaise, 540000)))[0].token);
  expect((await confirmPayment(db, "o1", "p1", later(21)))?.status).toBe("refund_due");
});

test("a late payment can't bring back an old price, an ended coupon, a room off sale or a past date", async () => {
  const set = (values: Partial<typeof roomTypes.$inferInsert>) => db.update(roomTypes).set(values).where(eq(roomTypes.id, types[0].id));
  const late = async (order: string, at = later(20)) => (await confirmPayment(db, order, `p-${order}`, at))?.status;
  try {
    await hold("dear"); await set({ pricePaise: 350000 });
    expect(await late("dear")).toBe("refund_due");
    await set({ pricePaise: 300000 });
    await hold("off", later(30)); await set({ active: false });
    expect(await late("off", later(50))).toBe("refund_due");
    await set({ active: true });
    await hold("past", later(60));
    expect(await late("past", new Date("2027-03-11T06:00:00Z"))).toBe("refund_due");
    await addCoupon();
    await hold("ended", later(80), { couponCode: "WINTER", expectedPaise: 540000 });
    await db.update(coupons).set({ active: false });
    expect(await late("ended", later(100))).toBe("refund_due");
    // In time, the guest keeps the price they were shown.
    await hold("intime", later(120)); await set({ pricePaise: 350000 });
    expect(await late("intime", later(121))).toBe("paid");
  } finally {
    await set({ pricePaise: 300000, active: true });
  }
});

test("a refund that got no answer never undoes Razorpay's own answer", async () => {
  const booking = await hold("o1");
  await confirmPayment(db, "o1", "p1", later(1));
  const [owed] = await cancelBooking(db, booking.id, 50, later(2));
  const claimed = await claimRefund(db, owed.id);
  await finishRefund(db, owed.id, { id: "r1", done: true }); // the webhook is first
  expect(await finishRefund(db, owed.id, { id: null, done: false, failed: true, claimed: claimed.refundId })).toBeNull();
  await expect(claimRefund(db, owed.id)).rejects.toThrow(/already refunded/);

  const next = await hold("o2", later(3));
  await confirmPayment(db, "o2", "p2", later(4));
  const [slow] = await cancelBooking(db, next.id, 50, later(5));
  await claimRefund(db, slow.id);
  await finishRefund(db, slow.id, { id: "r2", done: false }); // accepted, and its bank is working on it
  expect(await finishRefund(db, slow.id, { id: null, done: false, failed: true, claimed: null })).toBeNull();
  await expect(claimRefund(db, slow.id)).rejects.toThrow(/no payment to refund/);
});

test("staff bookings block the room and owe nothing online", async () => {
  await createStaffBooking(db, { roomIds: [roomId], ...stay, guests: 2, guestName: "Walk-in" }, now);
  await expect(hold("o1")).rejects.toThrow(/just taken/);
});

test("stay dates are checked against the date in Srinagar", () => {
  const lateEvening = new Date("2027-01-01T20:00:00Z"); // already 2 January at the hotel
  expect(stayProblem("2027-01-01", "2027-01-03", lateEvening)).toMatch(/past/);
  expect(stayProblem("2027-01-02", "2027-01-03", lateEvening)).toBeNull();
  expect(stayProblem("2027-01-05", "2027-01-05", now)).toMatch(/after/);
  expect(stayProblem("2027-02-30", "2027-03-02", now)).toMatch(/Choose/);
  expect(stayProblem("2027-01-05", "2027-03-05", now)).toMatch(/call/);
});

test("several rooms in one booking: each is priced with its own extras, and all are held or none", async () => {
  const [extra] = await db.insert(rooms).values({ number: "S9", typeId: types[0].id, sort: 9 }).returning();
  try {
    const two = [pick(0), pick(0), pick(1, { adults: 3, bedding: true })];
    const b = await hold("o1", now, { rooms: two });
    // Two nights of 3,000, 3,000, and 2,200 + 800 bedding.
    expect([b.totalPaise, b.guests]).toEqual([(300000 + 300000 + 300000) * 2, 7]);
    const found = (await findByToken(db, b.token))!;
    expect(found.rooms.map((r) => [r.number, r.bedding, r.beddingPaise])).toEqual([["S1", false, 0], ["S9", false, 0], ["S2", true, 80000]]);
    // S3 is free, but the other type isn't, so nothing at all is held.
    await expect(hold("o2", now, { rooms: [pick(2), pick(0)] })).rejects.toThrow(/just taken/);
    expect((await freeRooms(db, stay, now)).map((r) => r.number)).toEqual(["S3", "S4"]);
    await confirmPayment(db, "o1", "p1", later(1));
    const mail = await db.select().from(emails);
    const to = (who: string) => mail.find((e) => e.kind === `${who}-confirmed`)!.text;
    expect(to("guest")).toContain("Room 1: Sample Deluxe, 2 adults");
    expect(to("guest")).not.toMatch(/S1|S2|S9/); // guests never see room numbers
    expect(to("staff")).toContain("Room 1: S1 Sample Deluxe, 2 adults");
    await cancelBooking(db, b.id, 0);
    expect(await freeRooms(db, stay, now)).toHaveLength(5);
  } finally {
    await clear();
    await db.delete(rooms).where(eq(rooms.id, extra.id));
  }
});

test("a hall is booked for one day of the stay: priced once, and free for others on the other days", async () => {
  const long = { checkIn: "2027-03-10", checkOut: "2027-03-13" };
  const b = await hold("o1", now, { ...long, rooms: [pick(0), pick(3, { day: "2027-03-11" })] });
  expect([b.totalPaise, b.guests]).toEqual([300000 * 3 + 120000, 2]);
  const freeDays = async () => (await availability(db, long, now)).find((t) => t.hall)!.freeDays;
  expect(await freeDays()).toEqual(["2027-03-10", "2027-03-12"]);
  await confirmPayment(db, "o1", "p1", later(1));
  await expect(hold("o2", now, { ...long, rooms: [pick(3, { day: "2027-03-11" })] })).rejects.toThrow(/just taken/);
  await expect(hold("o2", now, { ...long, rooms: [pick(3, { day: "2027-03-13" })] })).rejects.toThrow(/day during your stay/);
  await expect(hold("o2", now, { ...long, rooms: [pick(3)] })).rejects.toThrow(/day during your stay/);
  await expect(hold("o2", now, { ...long, rooms: [pick(3, { day: "2027-03-10" }), pick(3, { day: "2027-03-12" })] })).rejects.toThrow(/one day/);
  // Only the hall: the booking is for that day alone.
  const only = await hold("o2", now, { ...long, rooms: [pick(3, { day: "2027-03-12" })] });
  expect([only.checkIn, only.checkOut, only.totalPaise, only.guests]).toEqual(["2027-03-12", "2027-03-13", 120000, 0]);
  await expect(createStaffBooking(db, { ...long, roomIds: [(await findByToken(db, only.token))!.rooms[0].roomId], guests: 1, guestName: "Desk", hallDay: "2027-03-12" })).rejects.toThrow(/just taken/);
  const [mail] = (await db.select().from(emails)).filter((e) => e.kind === "guest-confirmed");
  expect(mail.text).toContain("Hall: Sample Dining Hall, Thu, 11 Mar, 2027");
  const room = (await findByToken(db, b.token))!.rooms.find((r) => r.hall)!;
  await expect(moveRoom(db, room.id, (await db.select().from(rooms).where(eq(rooms.number, "S2")))[0].id, now)).rejects.toThrow(/one room to another/);
  await cancelBooking(db, b.id, 0);
  expect(await freeDays()).toEqual(["2027-03-10", "2027-03-11"]);
});

test("a hall day paid for late is only kept if that day is still free", async () => {
  const long = { checkIn: "2027-03-10", checkOut: "2027-03-13" };
  await hold("o1", now, { ...long, rooms: [pick(0), pick(3, { day: "2027-03-11" })] });
  await hold("o2", later(20), { ...long, rooms: [pick(3, { day: "2027-03-12" })] });
  expect((await confirmPayment(db, "o1", "p1", later(21)))?.status).toBe("paid");
  await hold("o3", later(21), { ...long, rooms: [pick(3, { day: "2027-03-10" })] });
  await hold("o4", later(60), { ...long, rooms: [pick(3, { day: "2027-03-10" })] });
  expect((await confirmPayment(db, "o3", "p3", later(61)))?.status).toBe("refund_due");
});

test("sales count each night as it happens, share a total by price, and leave out what was cancelled", async () => {
  await addCoupon({ value: 50 });
  await hold("o1", now, { checkIn: "2027-03-31", checkOut: "2027-04-02", rooms: [pick(0), pick(3, { day: "2027-04-01" })], couponCode: "WINTER", expectedPaise: 360000 });
  await confirmPayment(db, "o1", "p1", later(1));
  const s2 = (await db.select().from(rooms).where(eq(rooms.number, "S2")))[0].id;
  await createStaffBooking(db, { roomIds: [s2], checkIn: "2027-04-01", checkOut: "2027-04-03", guests: 1, guestName: "Desk", totalPaise: 100000 });
  const gone = await createStaffBooking(db, { roomIds: [s2], checkIn: "2027-04-03", checkOut: "2027-04-04", guests: 1, guestName: "Gone", totalPaise: 700000 });
  await cancelBooking(db, gone.id, 0);
  await createStaffBooking(db, { roomIds: [s2], checkIn: "2027-04-04", checkOut: "2027-04-05", guests: 1, guestName: "Unpriced" });
  await db.insert(sales).values([{ day: "2027-04-02", kind: "hall", amountPaise: 45000 }, { day: "2027-05-01", kind: "room", amountPaise: 1 }]);
  try {
    const found = await salesByDay(db, "2027-03-01", "2027-04-30");
    expect([...found]).toEqual([
      ["2027-03-31", { roomPaise: 150000, hallPaise: 0 }], ["2027-04-01", { roomPaise: 200000, hallPaise: 60000 }], ["2027-04-02", { roomPaise: 50000, hallPaise: 45000 }],
    ]);
    // The same whichever part of the stay is asked about.
    expect((await salesByDay(db, "2027-04-01", "2027-04-01")).get("2027-04-01")).toEqual({ roomPaise: 200000, hallPaise: 60000 });
    expect((await unpriced(db, "2027-04-01", "2027-04-30")).map((b) => b.guestName)).toEqual(["Unpriced"]);
    // 5% inside 1,050 is 50, and 18% inside 1,180 is 180.
    expect(taxOf({ roomPaise: 105000, hallPaise: 118000 }, { roomTax: 500, hallTax: 1800 })).toBe(23000);
  } finally {
    await db.delete(sales);
  }
});

test("two guests after the last rooms of two types can't block each other or share a room", async () => {
  const results = await Promise.allSettled([hold("o1", now, { rooms: [pick(0), pick(1)] }), hold("o2", now, { rooms: [pick(1), pick(0)] }), hold("o3", now, { rooms: [pick(1)] })]);
  expect(results.filter((r) => r.status === "fulfilled").length).toBeLessThanOrEqual(1);
  expect(new Set((await db.select().from(bookedRooms)).map((r) => r.roomId)).size).toBe((await db.select().from(bookedRooms)).length);
});

test("a late payment gets another room of the same type when the first one has gone", async () => {
  const [spare] = await db.insert(rooms).values({ number: "S9", typeId: types[0].id, sort: 9 }).returning();
  try {
    const slow = await hold("o1");
    await hold("o2", later(20)); // takes S1 after the first hold ended
    expect((await confirmPayment(db, "o1", "p1", later(21)))?.status).toBe("paid");
    expect((await findByToken(db, slow.token))!.rooms.map((r) => r.number)).toEqual(["S9"]);
  } finally {
    await clear();
    await db.delete(rooms).where(eq(rooms.id, spare.id));
  }
});

test("who fits in a room, with children and extra bedding", () => {
  const triple = { name: "Triple", pricePaise: 1, adults: 3, children: 2, bedding: true, hall: false };
  const standard = { name: "Standard", pricePaise: 1, adults: 2, children: 1, bedding: false, hall: false };
  const fits = (type: typeof triple, adults: number, children: number, bedding = false) => peopleProblem(type, { adults, children, bedding }) === null;
  expect([fits(standard, 2, 1), fits(standard, 1, 2), fits(standard, 3, 0), fits(standard, 2, 2), fits(standard, 0, 1), fits(standard, 2, 0, true)]).toEqual([true, true, false, false, false, false]);
  expect([fits(triple, 3, 2), fits(triple, 4, 0), fits(triple, 4, 2, true), fits(triple, 5, 0, true), fits(triple, 3, 4, true)]).toEqual([true, false, true, false, false]);
});

test("changing the bedding price affects new bookings only, and an old page is told", async () => {
  const first = await hold("o1", now, { rooms: [pick(1, { bedding: true })] });
  await db.update(extras).set({ beddingPaise: 100000 });
  try {
    await expect(hold("o2", now, { checkIn: "2027-05-01", checkOut: "2027-05-02", rooms: [pick(1, { bedding: true })] })).rejects.toThrow(/price has changed/);
    expect((await confirmPayment(db, "o1", "p1", later(1)))?.status).toBe("paid");
    expect((await findByToken(db, first.token))!.rooms[0].beddingPaise).toBe(80000);
  } finally {
    await db.update(extras).set({ beddingPaise: 80000 });
  }
});

test("a paid booking earns one 15% coupon, for that guest only, once, and cancelling ends it", async () => {
  const b = await hold("o1", now, { plan: "advance" });
  expect((await findByToken(db, b.token))!.nextCoupon).toBeUndefined(); // nothing before paying
  await confirmPayment(db, "o1", "p1", later(1));
  await addPayment(db, b.id, { kind: "balance", amountPaise: 420000, orderId: "o2" });
  await confirmPayment(db, "o2", "p2", later(2));
  const all = await db.select().from(coupons);
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ kind: "percent", value: 15, usageLimit: 1, bookingId: b.id, customerId: b.customerId, expiresOn: "2028-03-11", active: true });
  expect((await db.select().from(emails)).find((e) => e.kind === "guest-confirmed")!.text).toContain(all[0].code);

  const next = { checkIn: "2027-05-01", checkOut: "2027-05-02", couponCode: all[0].code, expectedPaise: 255000 };
  await expect(hold("x", now, { ...next, email: "friend@example.com" })).rejects.toThrow(/email address we sent it to/);
  await hold("o3", later(3), next);
  await expect(hold("o4", later(4), { ...next, checkIn: "2027-06-01", checkOut: "2027-06-02" })).rejects.toThrow(/fully used/);
  await cancelBooking(db, b.id, 100, later(5));
  await expect(hold("o5", later(30), next)).rejects.toThrow(/isn't valid/);
  expect((await db.select().from(emails)).find((e) => e.kind === "guest-cancelled")!.text).toContain("no longer works");
});

test("staff can move a guest to a free room, but not onto somebody else", async () => {
  const b = await createStaffBooking(db, { roomIds: [roomId], ...stay, guests: 2, guestName: "Walk-in" }, now);
  await hold("o1", now, { rooms: [pick(1)] });
  const all = await db.select().from(rooms).orderBy(rooms.sort);
  const line = async () => (await findByToken(db, b.token))!.rooms[0];
  await expect(moveRoom(db, (await line()).id, all[1].id, now)).rejects.toThrow(/just taken/);
  await moveRoom(db, (await line()).id, all[2].id, now);
  expect((await line()).number).toBe("S3");
  expect(await free(stay.checkIn, stay.checkOut)).toBe(true);
});
