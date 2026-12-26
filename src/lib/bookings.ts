import { randomBytes, randomInt } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookedRooms, bookings, coupons, customers, payments, rooms, roomTypes, type Booking, type Coupon, type Extras, type Payment, type Room, type RoomType } from "@/db/schema";
import { active, getExtras, isFree, taken } from "./catalogue";
import { addDays, oneDay, today } from "./dates";
import { queueEmails } from "./email";
import { HOLD_MINUTES, MAX_ROOMS, NEXT_STAY } from "./hotel";
import { rupees } from "./format";
import { couponProblem, dueNow, nightly, peopleProblem, priceStay, type Choice, type Plan, type Terms } from "./pricing";
import { keptOf, shareOf, type RefundShare } from "./refunds";
import type { RoomLine } from "./rooms";

type Tx = Pick<Db, "select" | "selectDistinct" | "insert" | "update">;
export type DeskMethod = Exclude<Payment["method"], "razorpay">;
type Stay = { checkIn: string; checkOut: string };

export class BookingError extends Error {}

const bySort = (a: Room, b: Room) => a.sort - b.sort || a.number.localeCompare(b.number);

/**
 * Guests after the same rooms wait for each other here, always in the same order so two bookings can't block each other.
 * The database rule no_overlap backs this up. Finished holds would still trip that rule, so they are closed first.
 */
async function lockRooms(tx: Tx, which: ReturnType<typeof or>, now: Date, ignoreId?: string) {
  const locked = await tx.select().from(rooms).where(which).orderBy(asc(rooms.id)).for("update");
  if (!locked.length) return locked;
  const theirs = tx.select({ id: bookedRooms.bookingId }).from(bookedRooms).where(inArray(bookedRooms.roomId, locked.map((r) => r.id)));
  await tx.update(bookings).set({ status: "expired" })
    .where(and(inArray(bookings.id, theirs), eq(bookings.status, "held"), lte(bookings.holdExpiresAt, now), ignoreId ? ne(bookings.id, ignoreId) : undefined));
  return locked;
}

type Wanted = { typeId: string; day?: string };
/** A hall is taken for its own day only, and a room for the whole stay. */
const datesOf = (line: { day?: string }, stay: Stay): Stay => (line.day ? oneDay(line.day) : { checkIn: stay.checkIn, checkOut: stay.checkOut });

/** A free room for each type asked for, in the same order, or null if there aren't enough. `keep` are the first ones to try. */
async function pickRooms(tx: Tx, wanted: Wanted[], stay: Stay, now: Date, own?: { bookingId: string; keep: string[] }) {
  const locked = await lockRooms(tx, inArray(rooms.typeId, wanted.map((w) => w.typeId)), now, own?.bookingId);
  const list = await taken(tx, stay, now, own?.bookingId);
  const kept = (r: Room) => (own?.keep.includes(r.id) ? 0 : 1);
  const spare = locked.filter((r) => r.active && !r.removed).sort((a, b) => kept(a) - kept(b) || bySort(a, b));
  const picked: Room[] = [];
  for (const want of wanted) {
    const at = spare.findIndex((r) => r.typeId === want.typeId && isFree(list, r.id, datesOf(want, stay)));
    if (at < 0) return null;
    picked.push(...spare.splice(at, 1));
  }
  return picked;
}

type Who = { customerId?: string | null; phone?: string | null; holds?: string[] };

/**
 * Why this coupon has no uses left, or null. Unpaid holds count towards the total while they last, so it can't be overrun.
 * Nobody has proved that the email or phone on an unpaid hold is theirs. So one guest's own limit counts paid bookings and
 * the holds of the same browser (`holds`); confirmPayment checks it again.
 */
async function limitProblem(tx: Tx, coupon: Coupon, who: Who, now: Date, ignoreId?: string) {
  if (coupon.customerId && who.customerId && coupon.customerId !== who.customerId) return "That coupon only works with the email address we sent it to.";
  const uses = async (mine?: ReturnType<typeof or>) => {
    const [row] = await tx.select({ n: count() }).from(bookings)
      .where(and(eq(bookings.couponId, coupon.id), active(now), ignoreId ? ne(bookings.id, ignoreId) : undefined, mine));
    return row.n;
  };
  if (coupon.usageLimit !== null && (await uses()) >= coupon.usageLimit) return "That coupon has been fully used.";
  if (coupon.perCustomerLimit !== null && who.customerId) {
    // The last ten digits, so +91 and 0 in front don't make a new customer.
    const digits = (who.phone ?? "").replace(/\D/g, "").slice(-10);
    const mine = or(
      eq(bookings.customerId, who.customerId),
      digits ? sql`right(regexp_replace(${bookings.phone}, '[^0-9]', '', 'g'), 10) = ${digits}` : undefined,
    );
    const counted = or(and(mine, eq(bookings.status, "confirmed")), who.holds?.length ? inArray(bookings.id, who.holds) : undefined);
    if ((await uses(counted)) >= coupon.perCustomerLimit) return "That coupon can't be used for this booking.";
  }
  return null;
}

const cleanCode = (code: string) => code.trim().toUpperCase();

const NO_ROOMS = "Choose at least one room.";

/** The types and today's prices for what a guest picked. Refuses anything the website doesn't offer. */
async function offers(tx: Tx, choices: Choice[], stay: Stay) {
  if (!choices.length) throw new BookingError(NO_ROOMS);
  const [types, extras] = await Promise.all([tx.select().from(roomTypes).where(inArray(roomTypes.id, choices.map((c) => c.typeId))), getExtras(tx)]);
  const lines = choices.map((asked) => {
    const type = types.find((t) => t.id === asked.typeId);
    if (!type?.active || type.removed) throw new BookingError("One of those rooms can't be booked online right now. Please choose again.");
    const choice = type.hall ? { ...asked, adults: 0, children: 0 } : { ...asked, day: undefined };
    if (type.hall && !(choice.day && choice.day >= stay.checkIn && choice.day < stay.checkOut)) throw new BookingError(`Choose a day during your stay for the ${type.name}.`);
    const problem = peopleProblem(type, choice);
    if (problem) throw new BookingError(problem);
    return { type, choice, prices: nightly(type, choice, extras) };
  });
  // A hall comes on top, so a full group can still have one.
  if (lines.filter((l) => !l.type.hall).length > MAX_ROOMS) throw new BookingError(`You can book up to ${MAX_ROOMS} rooms online. For more, please call reception.`);
  if (lines.filter((l) => l.type.hall).length > 1) throw new BookingError("One booking can have the hall for one day. For more days, please call reception.");
  return lines;
}

/** Checks a coupon against a stay, for showing before booking. Booking works it out again. */
export async function quote(db: Tx, choices: Choice[], stay: Stay, code: string, now = new Date()) {
  const lines = (await offers(db, choices, stay)).map((o) => o.prices);
  const [coupon] = await db.select().from(coupons).where(eq(coupons.code, cleanCode(code)));
  const problem = couponProblem(coupon, priceStay(lines, stay).subtotalPaise, now) ?? (await limitProblem(db, coupon, {}, now));
  if (problem) throw new BookingError(problem);
  const { kind, value, minPaise, maxDiscountPaise, expiresOn, active: on } = coupon;
  const terms: Terms = { kind, value, minPaise, maxDiscountPaise, expiresOn, active: on };
  return { ...priceStay(lines, stay, coupon), terms };
}

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const letters = (n: number) => Array.from({ length: n }, () => LETTERS[randomInt(LETTERS.length)]).join("");
const newReference = () => `GUL-${letters(6)}`;

type Guest = { guestName: string; email?: string; phone?: string; notes?: string };
/** expectedPaise is the total the guest was shown. It is only compared, never used as the price. */
export type WebBooking = Stay & Guest & { rooms: Choice[]; email: string; plan: Plan; couponCode?: string; expectedPaise: number };
/** Staff pick the rooms themselves. Without a total, the money is handled elsewhere. */
export type StaffBooking = Stay & Guest & { roomIds: string[]; guests: number; bedding?: boolean; hallDay?: string; totalPaise?: number };

export const TAKEN = "Those rooms were just taken for these dates. Please choose other dates or another room.";

/** Turns the database's own refusal of a double booking into a normal message. */
async function refusingOverlap<T>(work: Promise<T>) {
  try {
    return await work;
  } catch (error) {
    for (let e = error as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
      if (e.code === "23P01") throw new BookingError(TAKEN);
    }
    throw error;
  }
}

/** Holds the rooms for a short time while the guest pays. `holds` are the bookings already made in this browser. */
export function createWebBooking(db: Db, input: WebBooking, now = new Date(), holds: string[] = []) {
  const { plan, couponCode, expectedPaise, rooms: choices, checkIn, checkOut, ...details } = input;
  return refusingOverlap(
    db.transaction(async (tx) => {
      const lines = await offers(tx, choices, { checkIn, checkOut });
      // Without a room there is no stay, only the day of the hall. Cancelling is judged by it too.
      const stay = lines.every((l) => l.type.hall) ? datesOf(lines[0].choice, input) : { checkIn, checkOut };
      const picked = await pickRooms(tx, lines.map((l) => l.choice), stay, now);
      if (!picked) throw new BookingError(TAKEN);

      const email = input.email.toLowerCase();
      const [customer] = await tx.insert(customers).values({ email })
        .onConflictDoUpdate({ target: customers.email, set: { email } }).returning();

      const prices = lines.map((l) => l.prices);
      let coupon: Coupon | undefined;
      if (couponCode?.trim()) {
        [coupon] = await tx.select().from(coupons).where(eq(coupons.code, cleanCode(couponCode))).for("update");
        const problem = couponProblem(coupon, priceStay(prices, stay).subtotalPaise, now)
          ?? (await limitProblem(tx, coupon, { customerId: customer.id, phone: input.phone, holds }, now));
        if (problem) throw new BookingError(problem);
      }
      const price = priceStay(prices, stay, coupon);
      if (price.totalPaise !== expectedPaise) throw new BookingError("The price has changed since you opened this page. Please reload it to see the new price.");

      const [booking] = await tx.insert(bookings).values({
        ...details, ...stay, ...price, plan, email,
        guests: lines.reduce((n, { choice: c }) => n + c.adults + c.children, 0),
        customerId: customer.id,
        couponId: coupon?.id,
        couponCode: coupon?.code,
        token: randomBytes(24).toString("base64url"),
        reference: newReference(),
        status: "held",
        source: "web",
        holdExpiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
      }).returning();
      await fillRooms(tx, booking, lines.map((l, i) => ({ ...l.choice, ...l.prices, ...datesOf(l.choice, stay), roomId: picked[i].id })));
      return booking;
    }),
  );
}

type Line = Omit<typeof bookedRooms.$inferInsert, "bookingId" | "status">;
const fillRooms = (tx: Tx, { id: bookingId, status }: Booking, lines: Line[]) =>
  tx.insert(bookedRooms).values(lines.map((line) => ({ ...line, bookingId, status })));

/** Phone, walk-in and travel-site bookings: confirmed at once. */
export const createStaffBooking = (db: Db, input: StaffBooking, now = new Date()) => insertConfirmed(db, { ...input, hallDay: input.hallDay ?? input.checkIn }, "staff", now);

/** Shuts a room for repairs. cancelBooking opens it again. */
export const createClosure = (db: Db, input: Stay & { roomId: string; reason: string }, now = new Date()) =>
  insertConfirmed(db, { roomIds: [input.roomId], checkIn: input.checkIn, checkOut: input.checkOut, guests: 0, guestName: input.reason }, "closure", now);

/** Rooms chosen by staff, who may use ones that aren't on the website. With a `hallDay`, a hall is only taken for that day. */
async function claimRooms(tx: Tx, ids: string[], stay: Stay, now: Date, hallDay?: string) {
  if (!ids.length) throw new BookingError(NO_ROOMS);
  const locked = await lockRooms(tx, inArray(rooms.id, ids), now);
  if (locked.length !== new Set(ids).size || locked.some((r) => r.removed)) throw new BookingError("That room doesn't exist any more.");
  const halls = new Set((await tx.select({ id: roomTypes.id }).from(roomTypes).where(eq(roomTypes.hall, true))).map((t) => t.id));
  const list = await taken(tx, stay, now);
  const claimed = locked.sort(bySort).map((r) => ({ ...r, hall: halls.has(r.typeId), dates: datesOf(halls.has(r.typeId) ? { day: hallDay } : {}, stay) }));
  if (claimed.some((r) => !isFree(list, r.id, r.dates))) throw new BookingError(TAKEN);
  return claimed;
}

function insertConfirmed(db: Db, input: StaffBooking, source: "staff" | "closure", now: Date) {
  const { totalPaise = 0, roomIds, bedding = false, hallDay, ...details } = input;

  return refusingOverlap(
    db.transaction(async (tx) => {
      const claimed = await claimRooms(tx, roomIds, input, now, hallDay);
      if (hallDay && (hallDay < input.checkIn || hallDay >= input.checkOut) && claimed.some((r) => r.hall)) throw new BookingError("The day for the hall must be during the stay.");
      const [booking] = await tx.insert(bookings).values({
        ...details, plan: "full", subtotalPaise: totalPaise, totalPaise, status: "confirmed", source, confirmedAt: now,
        token: randomBytes(24).toString("base64url"),
        reference: newReference(),
      }).returning();
      await fillRooms(tx, booking, claimed.map((r) => ({ roomId: r.id, typeId: r.typeId, bedding: bedding && !r.hall, ...r.dates })));
      return booking;
    }),
  );
}

export type ChannelStay = Stay & { typeId: string; rooms: number; guestName: string; guests: number; phone: string | null; notes: string | null; totalPaise: number };

/** A booking made on a travel site. It gets free rooms of its type, or is refused if there aren't enough. No emails: the travel site writes to the guest. */
export function createChannelBooking(db: Db, input: ChannelStay & { channel: string; channelReference: string }, now = new Date()) {
  const { typeId, rooms: many, totalPaise, ...details } = input;
  return refusingOverlap(
    db.transaction(async (tx) => {
      const picked = await pickRooms(tx, Array.from({ length: many }, () => ({ typeId })), input, now);
      if (!picked) throw new BookingError(TAKEN);
      const [booking] = await tx.insert(bookings).values({
        ...details, plan: "full", subtotalPaise: totalPaise, totalPaise, status: "confirmed", source: "channel", confirmedAt: now,
        token: randomBytes(24).toString("base64url"), reference: newReference(),
      }).returning();
      await fillRooms(tx, booking, picked.map((r) => ({ roomId: r.id, typeId, checkIn: input.checkIn, checkOut: input.checkOut })));
      return booking;
    }),
  );
}

/** The guest or the travel site changed the booking. The guest keeps the same room if it is free on the new dates. */
export function changeChannelBooking(db: Db, id: string, input: ChannelStay, now = new Date()) {
  const { typeId, rooms: many, totalPaise, guestName, guests, phone, checkIn, checkOut } = input;
  const details = { guestName, guests, phone, checkIn, checkOut }; // Not the notes: staff may have added their own.
  return refusingOverlap(
    db.transaction(async (tx) => {
      const lines = await tx.select().from(bookedRooms).where(eq(bookedRooms.bookingId, id)).orderBy(asc(bookedRooms.id));
      const moves = lines.length !== many || lines.some((l) => l.typeId !== typeId || l.checkIn !== input.checkIn || l.checkOut !== input.checkOut);
      const change = { ...details, subtotalPaise: totalPaise, totalPaise };
      if (!moves) return void (await tx.update(bookings).set(change).where(eq(bookings.id, id)));
      if (lines.length !== many) throw new BookingError("The number of rooms changed. Cancel this booking here and add the new one by hand.");
      // Staff may have moved the guest to a room of another type. It stays theirs unless the type they booked changed.
      await lockRooms(tx, or(eq(rooms.typeId, typeId), inArray(rooms.id, lines.map((l) => l.roomId))), now, id);
      const list = await taken(tx, input, now, id);
      const same = lines.every((l) => l.typeId === typeId && isFree(list, l.roomId, input));
      const ids = same ? lines.map((l) => l.roomId) : (await pickRooms(tx, lines.map(() => ({ typeId })), input, now, { bookingId: id, keep: lines.map((l) => l.roomId) }))?.map((r) => r.id);
      if (!ids) throw new BookingError(TAKEN);
      // Cancelled for a moment, so that neither the old dates nor the old rooms get in the way of the new ones.
      await tx.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, id));
      for (const [i, line] of lines.entries()) await tx.update(bookedRooms).set({ roomId: ids[i], typeId }).where(eq(bookedRooms.id, line.id));
      await tx.update(bookings).set({ ...change, status: "confirmed" }).where(eq(bookings.id, id));
    }),
  );
}

/** Puts a guest in another free room. What they booked and pay stays the same. */
export function moveRoom(db: Db, lineId: string, roomId: string, now = new Date()) {
  return refusingOverlap(
    db.transaction(async (tx) => {
      const [line] = await tx.select().from(bookedRooms).where(eq(bookedRooms.id, lineId));
      if (!line) throw new BookingError("Booking not found.");
      const [to] = await claimRooms(tx, [roomId], line, now);
      const [booked] = await tx.select().from(roomTypes).where(eq(roomTypes.id, line.typeId));
      if (booked.hall !== to.hall) throw new BookingError("A guest can only move from one room to another room.");
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, line.bookingId)).for("update");
      if (booking.status !== "confirmed" || booking.source === "closure") throw new BookingError("Only a confirmed booking can be moved.");
      const [from] = await tx.select().from(rooms).where(eq(rooms.id, line.roomId));
      await tx.update(bookedRooms).set({ roomId: to.id }).where(eq(bookedRooms.id, line.id));
      return { booking, from, to };
    }),
  );
}

/** What the guest owes at checkout: everything, or the advance. */
export const firstPayment = (b: Booking) => ({ kind: b.plan, amountPaise: dueNow(b.totalPaise, b.plan) });

export async function addPayment(db: Tx, bookingId: string, payment: Pick<Payment, "kind" | "amountPaise" | "orderId">) {
  await db.insert(payments).values({ bookingId, ...payment });
}

/** Money the hotel has and keeps, so part refunds are already taken off. */
export const paidSoFar = (list: Pick<Payment, "status" | "amountPaise" | "refundPaise">[]) => list.reduce((sum, p) => sum + keptOf(p), 0);

/** Money taken at the desk. It can't be more than what is still owed. */
export async function recordDeskPayment(db: Db, id: string, input: { amountPaise: number; method: DeskMethod; note?: string }, now = new Date()) {
  return db.transaction(async (tx) => {
    const { booking, rooms: lines, all } = await lockWithPayments(tx, id);
    if (booking.status !== "confirmed") throw new BookingError("Payments can only be added to a confirmed booking.");
    if (!booking.totalPaise) throw new BookingError("This booking has no price, so there is nothing to record against.");
    const paid = paidSoFar(all);
    const owed = booking.totalPaise - paid;
    if (input.amountPaise > owed) throw new BookingError(owed ? `Only ${rupees(owed)} is still owed.` : "This booking is already paid in full.");
    const kind = paid ? "balance" : input.amountPaise === booking.totalPaise ? "full" : "advance";
    const [payment] = await tx.insert(payments).values({ bookingId: id, ...input, kind, status: "paid", paidAt: now }).returning();
    // The guest's "fully paid" email, once nothing is left.
    if (kind === "balance" && input.amountPaise === owed) await queueEmails(tx, { booking, rooms: lines, paidPaise: booking.totalPaise }, "balance", payment);
    return payment;
  });
}

async function lockWithPayments(tx: Tx, id: string) {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
  if (!booking) throw new BookingError("Booking not found.");
  return { booking, rooms: await linesFor(tx, [id]), all: await tx.select().from(payments).where(eq(payments.bookingId, id)) };
}

/** Takes back a desk payment that was typed in by mistake. Online payments can only be refunded. */
export async function voidDeskPayment(db: Db, paymentId: string) {
  const [payment] = await db.update(payments).set({ status: "void", paidAt: null })
    .where(and(eq(payments.id, paymentId), ne(payments.method, "razorpay"), eq(payments.status, "paid"))).returning();
  if (!payment) throw new BookingError("Only a payment taken at the desk can be removed.");
  return payment;
}

/** Records that staff handed desk money back to the guest. */
export async function settleDeskRefund(db: Db, paymentId: string, share?: RefundShare, now = new Date()) {
  return db.transaction(async (tx) => {
    const payment = await claimRefund(tx as unknown as Db, paymentId, share);
    if (payment.method === "razorpay") throw new BookingError("That payment was made online, so refund it through Razorpay.");
    await finishRefund(tx as unknown as Db, paymentId, { id: null, done: true }, now);
    return payment;
  });
}

export type Edit = { guestName: string; phone: string | null; guests: number; notes: string | null };

/** Dates and price aren't editable: cancel and book again, so the price and availability rules always apply. */
export async function editBooking(db: Db, id: string, edit: Edit) {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
    if (before?.status !== "confirmed" || before.source === "closure") throw new BookingError("Only a confirmed booking can be changed.");
    await tx.update(bookings).set(edit).where(eq(bookings.id, id));
    return before;
  });
}

/** Frees the rooms. The order stays on file, so a payment already on its way is still matched. */
export async function releaseHold(db: Db, token: string) {
  await db.update(bookings).set({ status: "expired" }).where(and(eq(bookings.token, token), eq(bookings.status, "held")));
}

/**
 * Records a captured payment. Safe to call repeatedly: the browser and the webhook
 * both report the same payment, in either order.
 */
export async function confirmPayment(db: Db, orderId: string, paymentId: string, at?: Date): Promise<Payment | null> {
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ id: payments.bookingId }).from(payments).where(eq(payments.orderId, orderId));
    if (!found) return null;
    const lines = await linesFor(tx, [found.id]);
    const typeIds = lines.map((l) => l.typeId);
    await tx.select({ id: rooms.id }).from(rooms).where(or(inArray(rooms.typeId, typeIds), inArray(rooms.id, lines.map((l) => l.roomId)))).orderBy(asc(rooms.id)).for("update");
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, found.id)).for("update");
    const all = await tx.select().from(payments).where(eq(payments.bookingId, booking.id));
    const payment = all.find((p) => p.orderId === orderId)!;
    if (payment.status !== "created") return payment;
    const [coupon] = booking.couponId ? await tx.select().from(coupons).where(eq(coupons.id, booking.couponId)).for("update") : [];
    const now = at ?? new Date(); // Read after waiting for the locks, so a hold that ended meanwhile counts as ended.

    let keep = false;
    const couponLeft = async () => !coupon || !(await limitProblem(tx, coupon, booking, now, booking.id));
    if (booking.status === "held" && booking.holdExpiresAt! > now) keep = await couponLeft();
    else if (booking.status === "held" || booking.status === "expired") {
      // Late. The offer may have changed, and the rooms may be gone, but another free room of the same type is just as good.
      const types = await tx.select().from(roomTypes).where(inArray(roomTypes.id, typeIds));
      const picked = stillOffered(types, await getExtras(tx), lines, booking, coupon, now) && (await couponLeft())
        ? await pickRooms(tx, lines.map((l) => ({ typeId: l.typeId, day: l.hall ? l.checkIn : undefined })), booking, now, { bookingId: booking.id, keep: lines.map((l) => l.roomId) }) : null;
      if (picked) {
        keep = true;
        for (const [i, line] of lines.entries()) if (line.roomId !== picked[i].id) await tx.update(bookedRooms).set({ roomId: picked[i].id }).where(eq(bookedRooms.id, line.id));
      }
    } else if (booking.status === "confirmed") keep = paidSoFar(all) + payment.amountPaise <= booking.totalPaise; // Else paid twice.

    const [updated] = await tx.update(payments).set({ paymentId, paidAt: now, status: keep ? "paid" : "refund_due", failure: null })
      .where(eq(payments.id, payment.id)).returning();
    let current = booking;
    let nextCoupon: Coupon | undefined;
    if (keep && booking.status !== "confirmed") {
      [current] = await tx.update(bookings).set({ status: "confirmed", confirmedAt: now }).where(eq(bookings.id, booking.id)).returning();
      [nextCoupon] = await tx.insert(coupons).values({
        code: `THANKS-${letters(7)}`, kind: "percent", value: NEXT_STAY.percent, usageLimit: 1, customerId: booking.customerId, bookingId: booking.id,
        expiresOn: addDays(booking.checkOut, NEXT_STAY.days),
      }).onConflictDoNothing({ target: coupons.bookingId }).returning();
    }
    const paidPaise = paidSoFar(all) + (keep ? payment.amountPaise : 0);
    const booked = await linesFor(tx, [booking.id]);
    await queueEmails(tx, { booking: current, rooms: booked, paidPaise, nextCoupon }, keep ? (payment.kind === "balance" ? "balance" : "confirmed") : "refund_due", updated);
    return updated;
  });
}

/** Whether a guest could book the same stay online now, at the same price. Otherwise an old unpaid order would keep an old price alive. */
function stillOffered(types: RoomType[], extras: Extras, lines: RoomLine[], booking: Booking, coupon: Coupon | undefined, now: Date) {
  const prices = [];
  for (const line of lines) {
    const type = types.find((t) => t.id === line.typeId)!;
    if (!type.active || type.removed || peopleProblem(type, { adults: line.adults ?? 1, children: line.children ?? 0, bedding: line.bedding })) return false;
    prices.push(nightly(type, line, extras));
  }
  return booking.checkIn >= today(now) && !(coupon && couponProblem(coupon, booking.subtotalPaise, now))
    && priceStay(prices, booking, coupon).totalPaise === booking.totalPaise;
}

/** Cancels a confirmed booking. `share` is the percentage of everything paid that becomes owed back; 0 refunds nothing. */
export async function cancelBooking(db: Db, id: string, share: RefundShare | 0, now = new Date()) {
  return db.transaction(async (tx) => {
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
    if (booking?.status !== "confirmed") throw new BookingError("Only a confirmed booking can be cancelled.");
    const [updated] = await tx.update(bookings).set({ status: "cancelled", cancelledAt: now }).where(eq(bookings.id, id)).returning();
    const owed: Payment[] = [];
    const paid = share ? await tx.select().from(payments).where(and(eq(payments.bookingId, id), eq(payments.status, "paid"))).orderBy(asc(payments.createdAt)) : [];
    for (const p of paid) {
      owed.push(...(await tx.update(payments).set({ status: "refund_due", refundPaise: share === 100 ? null : shareOf(p.amountPaise, share) }).where(eq(payments.id, p.id)).returning()));
    }
    // Otherwise a guest could book, cancel for a full refund and keep the discount.
    const [nextCoupon] = await tx.update(coupons).set({ active: false }).where(eq(coupons.bookingId, id)).returning();
    await queueEmails(tx, { booking: updated, rooms: await linesFor(tx, [id]), paidPaise: 0, nextCoupon }, "cancelled");
    return owed;
  });
}

/**
 * Marks a refund as started, so two people can't start the same one. `share` only counts for a payment
 * that was kept when its booking was cancelled; otherwise the amount was settled then.
 */
export async function claimRefund(db: Db, paymentId: string, share: RefundShare = 100) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ booking: bookings.status, payment: payments }).from(payments)
      .innerJoin(bookings, eq(payments.bookingId, bookings.id)).where(eq(payments.id, paymentId)).for("update");
    const owed = row && (["refund_due", "refund_failed"].includes(row.payment.status) || (row.payment.status === "paid" && row.booking === "cancelled"));
    if (!owed) throw new BookingError("There is no payment to refund, or it is already refunded.");
    const [payment] = await tx.update(payments).set({ status: "refund_pending", ...(row.payment.status === "paid" && share !== 100 ? { refundPaise: shareOf(row.payment.amountPaise, share) } : {}) })
      .where(eq(payments.id, paymentId)).returning();
    return payment;
  });
}

/**
 * Records what Razorpay said about a refund. done: false means its bank is still working on it;
 * a webhook reports the outcome later, and may even arrive first or correct a timeout.
 * A failed refund keeps its id, if Razorpay gave one, so the next try is sent as a new refund.
 * `claimed` is for a refund that got no answer: the refund id the payment had when it was claimed. If anything newer is on
 * file, Razorpay did answer, and calling it failed could send the money twice. Returns null when nothing changed.
 */
export async function finishRefund(db: Db, paymentId: string, refund: { id: string | null; done: boolean; failed?: boolean; claimed?: string | null }, now = new Date()) {
  return db.transaction(async (tx) => {
    const from = refund.failed ? (refund.id ? (["refund_pending", "refunded"] as const) : (["refund_pending"] as const)) : refund.done ? (["refund_pending", "refund_failed"] as const) : (["refund_pending"] as const);
    const [payment] = await tx.update(payments)
      .set(refund.failed ? { status: "refund_failed", refundedAt: null, ...(refund.id ? { refundId: refund.id } : {}) }
        : refund.done ? { status: "refunded", refundId: refund.id, refundedAt: now } : { refundId: refund.id })
      .where(and(eq(payments.id, paymentId), inArray(payments.status, [...from]),
        refund.claimed === undefined ? undefined : refund.claimed === null ? isNull(payments.refundId) : eq(payments.refundId, refund.claimed))).returning();
    if (payment?.status !== "refunded") return payment ?? null;
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, payment.bookingId));
    const all = await tx.select().from(payments).where(eq(payments.bookingId, booking.id));
    await queueEmails(tx, { booking, rooms: await linesFor(tx, [booking.id]), paidPaise: paidSoFar(all) }, "refunded", payment);
    return payment;
  });
}

/** Keeps the reason a payment attempt failed. The order stays open, so the guest can try again. */
export async function noteFailure(db: Db, orderId: string, reason: string) {
  await db.update(payments).set({ failure: reason.slice(0, 300) }).where(and(eq(payments.orderId, orderId), eq(payments.status, "created")));
}

export async function paymentsFor(db: Tx, bookingIds: string[]) {
  return bookingIds.length ? db.select().from(payments).where(inArray(payments.bookingId, bookingIds)).orderBy(asc(payments.createdAt)) : [];
}

/** The rooms in these bookings, in the order the hotel lists them. */
export async function linesFor(db: Pick<Db, "select">, bookingIds: string[]): Promise<RoomLine[]> {
  if (!bookingIds.length) return [];
  const rows = await db.select({ line: bookedRooms, number: rooms.number, name: roomTypes.name, slug: roomTypes.slug, hall: roomTypes.hall }).from(bookedRooms)
    .innerJoin(rooms, eq(bookedRooms.roomId, rooms.id)).innerJoin(roomTypes, eq(bookedRooms.typeId, roomTypes.id))
    .where(inArray(bookedRooms.bookingId, bookingIds)).orderBy(asc(roomTypes.sort), asc(rooms.sort), asc(rooms.number));
  return rows.map(({ line, ...names }) => ({ ...line, ...names }));
}

async function describe(db: Tx, where: ReturnType<typeof eq>) {
  const [booking] = await db.select().from(bookings).where(where);
  if (!booking) return null;
  const [lines, list, [nextCoupon]] = await Promise.all([
    linesFor(db, [booking.id]), paymentsFor(db, [booking.id]), db.select().from(coupons).where(eq(coupons.bookingId, booking.id)),
  ]);
  const paidPaise = paidSoFar(list);
  return { booking, rooms: lines, payments: list, paidPaise, balancePaise: booking.totalPaise - paidPaise, nextCoupon: nextCoupon as Coupon | undefined };
}
export type BookingDetails = NonNullable<Awaited<ReturnType<typeof describe>>>;

export const findByToken = (db: Tx, token: string) => describe(db, eq(bookings.token, token));
export const findById = (db: Tx, id: string) => describe(db, eq(bookings.id, id));

/** A guest's own bookings, newest stay first. Unpaid holds that ran out are left out. */
export async function bookingsOf(db: Tx, customerId: string) {
  const rows = await db.select({ booking: bookings }).from(bookings).where(eq(bookings.customerId, customerId)).orderBy(desc(bookings.checkIn), desc(bookings.createdAt));
  const ids = rows.map((r) => r.booking.id);
  const [all, lines] = await Promise.all([paymentsFor(db, ids), linesFor(db, ids)]);
  return rows
    .map((r) => ({ ...r, rooms: lines.filter((l) => l.bookingId === r.booking.id), payments: all.filter((p) => p.bookingId === r.booking.id) }))
    .filter((r) => r.booking.status !== "expired" || r.payments.some((p) => p.paidAt));
}
