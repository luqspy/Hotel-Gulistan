import { randomBytes, randomInt } from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, coupons, customers, payments, rooms, type Booking, type Coupon, type Payment, type Room } from "@/db/schema";
import { today } from "./dates";
import { queueEmails } from "./email";
import { HOLD_MINUTES } from "./hotel";
import { rupees } from "./format";
import { couponProblem, dueNow, priceStay, type Plan } from "./pricing";
import { keptOf, shareOf, type RefundShare } from "./refunds";

type Tx = Pick<Db, "select" | "selectDistinct" | "insert" | "update">;
export type DeskMethod = Exclude<Payment["method"], "razorpay">;
type Stay = { checkIn: string; checkOut: string };

export class BookingError extends Error {}

/** A booking that keeps others out of its room: confirmed, or held with time left. */
const active = (now: Date) => or(eq(bookings.status, "confirmed"), and(eq(bookings.status, "held"), gt(bookings.holdExpiresAt, now)));
const overlaps = (stay: Stay) => and(lt(bookings.checkIn, stay.checkOut), gt(bookings.checkOut, stay.checkIn));

export const listRooms = (db: Tx) => db.select().from(rooms).where(eq(rooms.active, true)).orderBy(asc(rooms.sort), asc(rooms.number));

export async function findRoom(db: Tx, number: string) {
  const [room] = await db.select().from(rooms).where(and(eq(rooms.number, number), eq(rooms.active, true)));
  return room ?? null;
}

export async function isFree(db: Tx, roomId: string, stay: Stay, now = new Date()) {
  const [taken] = await db.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.roomId, roomId), overlaps(stay), active(now))).limit(1);
  return !taken;
}

/** Rooms on sale that are free on every night of the stay. */
export async function freeRooms(db: Tx, stay: Stay, now = new Date()) {
  const [all, taken] = await Promise.all([
    listRooms(db),
    db.selectDistinct({ id: bookings.roomId }).from(bookings).where(and(overlaps(stay), active(now))),
  ]);
  const busy = new Set(taken.map((t) => t.id));
  return all.filter((room) => !busy.has(room.id));
}

/** Guests changing the same room wait for each other here. The database rule in no_overlap backs this up. */
async function lockRoom(tx: Tx, id: string) {
  const [room] = await tx.select().from(rooms).where(eq(rooms.id, id)).for("update");
  if (!room) throw new BookingError("That room doesn't exist.");
  return room;
}

type Who = { customerId?: string | null; phone?: string | null; holds?: string[] };

/**
 * Why this coupon has no uses left, or null. Unpaid holds count towards the total while they last, so it can't be overrun.
 * Nobody has proved that the email or phone on an unpaid hold is theirs. So one guest's own limit counts paid bookings and
 * the holds of the same browser (`holds`); confirmPayment checks it again.
 */
async function limitProblem(tx: Tx, coupon: Coupon, who: Who, now: Date, ignoreId?: string) {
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

/** What a stay costs, for showing before booking. Booking works it out again. */
export async function quote(db: Tx, room: Room, stay: Stay, code?: string, now = new Date()) {
  const plain = priceStay(room.pricePaise, stay);
  if (!code?.trim()) return plain;
  const [coupon] = await db.select().from(coupons).where(eq(coupons.code, cleanCode(code)));
  const problem = couponProblem(coupon, plain.subtotalPaise, now) ?? (await limitProblem(db, coupon, {}, now));
  if (problem) throw new BookingError(problem);
  return priceStay(room.pricePaise, stay, coupon);
}

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newReference = () => `GUL-${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`;

export type NewBooking = Stay & { roomId: string; guests: number; guestName: string; email?: string; phone?: string; notes?: string };
/** expectedPaise is the total the guest was shown. It is only compared, never used as the price. */
export type WebBooking = NewBooking & { email: string; plan: Plan; couponCode?: string; expectedPaise: number };

const TAKEN = "Those dates were just taken. Please choose other dates or another room.";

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

async function claimRoom(tx: Tx, input: NewBooking, now: Date) {
  const room = await lockRoom(tx, input.roomId);
  // Finished holds would still trip the database rule, so close them first.
  await tx.update(bookings).set({ status: "expired" })
    .where(and(eq(bookings.roomId, room.id), eq(bookings.status, "held"), lte(bookings.holdExpiresAt, now)));
  if (!(await isFree(tx, room.id, input, now))) throw new BookingError(TAKEN);
  return room;
}

/** Holds the room for a short time while the guest pays. `holds` are the bookings already made in this browser. */
export function createWebBooking(db: Db, input: WebBooking, now = new Date(), holds: string[] = []) {
  const { plan, couponCode, expectedPaise, ...details } = input;
  return refusingOverlap(
    db.transaction(async (tx) => {
      const room = await claimRoom(tx, input, now);
      if (!room.active) throw new BookingError("That room can't be booked online right now.");
      if (input.guests > room.maxGuests) throw new BookingError(`This room sleeps up to ${room.maxGuests}. For more guests, ask reception for extra bedding.`);

      const email = input.email.toLowerCase();
      const [customer] = await tx.insert(customers).values({ email })
        .onConflictDoUpdate({ target: customers.email, set: { email } }).returning();

      let coupon: Coupon | undefined;
      if (couponCode?.trim()) {
        [coupon] = await tx.select().from(coupons).where(eq(coupons.code, cleanCode(couponCode))).for("update");
        const problem = couponProblem(coupon, priceStay(room.pricePaise, input).subtotalPaise, now)
          ?? (await limitProblem(tx, coupon, { customerId: customer.id, phone: input.phone, holds }, now));
        if (problem) throw new BookingError(problem);
      }
      const price = priceStay(room.pricePaise, input, coupon);
      if (price.totalPaise !== expectedPaise) throw new BookingError("The price has changed since you opened this page. Please reload it to see the new price.");

      const [booking] = await tx.insert(bookings).values({
        ...details, ...price, plan, email,
        customerId: customer.id,
        couponId: coupon?.id,
        couponCode: coupon?.code,
        token: randomBytes(24).toString("base64url"),
        reference: newReference(),
        status: "held",
        source: "web",
        holdExpiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
      }).returning();
      return booking;
    }),
  );
}

/** Phone, walk-in and travel-site bookings: confirmed at once. Without a total, the money is handled elsewhere. */
export const createStaffBooking = (db: Db, input: NewBooking & { totalPaise?: number }, now = new Date()) => insertConfirmed(db, input, "staff", now);

/** Shuts a room for repairs. cancelBooking opens it again. */
export const createClosure = (db: Db, input: Stay & { roomId: string; reason: string }, now = new Date()) =>
  insertConfirmed(db, { roomId: input.roomId, checkIn: input.checkIn, checkOut: input.checkOut, guests: 0, guestName: input.reason }, "closure", now);

function insertConfirmed(db: Db, input: NewBooking & { totalPaise?: number }, source: "staff" | "closure", now: Date) {
  const { totalPaise = 0, ...details } = input;
  return refusingOverlap(
    db.transaction(async (tx) => {
      await claimRoom(tx, input, now);
      const [booking] = await tx.insert(bookings).values({
        ...details, plan: "full", subtotalPaise: totalPaise, totalPaise, status: "confirmed", source, confirmedAt: now,
        token: randomBytes(24).toString("base64url"),
        reference: newReference(),
      }).returning();
      return booking;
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
    const { booking, room, all } = await lockWithPayments(tx, id);
    if (booking.status !== "confirmed") throw new BookingError("Payments can only be added to a confirmed booking.");
    if (!booking.totalPaise) throw new BookingError("This booking has no price, so there is nothing to record against.");
    const paid = paidSoFar(all);
    const owed = booking.totalPaise - paid;
    if (input.amountPaise > owed) throw new BookingError(owed ? `Only ${rupees(owed)} is still owed.` : "This booking is already paid in full.");
    const kind = paid ? "balance" : input.amountPaise === booking.totalPaise ? "full" : "advance";
    const [payment] = await tx.insert(payments).values({ bookingId: id, ...input, kind, status: "paid", paidAt: now }).returning();
    // The guest's "fully paid" email, once nothing is left.
    if (kind === "balance" && input.amountPaise === owed) await queueEmails(tx, { booking, room, paidPaise: booking.totalPaise }, "balance", payment);
    return payment;
  });
}

async function lockWithPayments(tx: Tx, id: string) {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
  if (!booking) throw new BookingError("Booking not found.");
  const [room] = await tx.select().from(rooms).where(eq(rooms.id, booking.roomId));
  return { booking, room, all: await tx.select().from(payments).where(eq(payments.bookingId, id)) };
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

/** Dates, room and price aren't editable: cancel and book again, so the price and availability rules always apply. */
export async function editBooking(db: Db, id: string, edit: Edit) {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
    if (before?.status !== "confirmed" || before.source === "closure") throw new BookingError("Only a confirmed booking can be changed.");
    await tx.update(bookings).set(edit).where(eq(bookings.id, id));
    return before;
  });
}

/** Frees the room. The order stays on file, so a payment already on its way is still matched. */
export async function releaseHold(db: Db, token: string) {
  await db.update(bookings).set({ status: "expired" }).where(and(eq(bookings.token, token), eq(bookings.status, "held")));
}

/**
 * Records a captured payment. Safe to call repeatedly: the browser and the webhook
 * both report the same payment, in either order.
 */
export async function confirmPayment(db: Db, orderId: string, paymentId: string, at?: Date): Promise<Payment | null> {
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ booking: bookings }).from(payments)
      .innerJoin(bookings, eq(payments.bookingId, bookings.id)).where(eq(payments.orderId, orderId));
    if (!found) return null;
    const room = await lockRoom(tx, found.booking.roomId);
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, found.booking.id)).for("update");
    const all = await tx.select().from(payments).where(eq(payments.bookingId, booking.id));
    const payment = all.find((p) => p.orderId === orderId)!;
    if (payment.status !== "created") return payment;
    const [coupon] = booking.couponId ? await tx.select().from(coupons).where(eq(coupons.id, booking.couponId)).for("update") : [];
    const now = at ?? new Date(); // Read after waiting for the locks, so a hold that ended meanwhile counts as ended.

    let keep = false;
    const inTime = booking.status === "held" && booking.holdExpiresAt! > now;
    const couponLeft = async () => !coupon || !(await limitProblem(tx, coupon, booking, now, booking.id));
    // While this row says held, nobody else can have the room. Late, the offer itself may have changed.
    if (booking.status === "held") keep = (inTime || stillOffered(room, booking, coupon, now)) && (await couponLeft());
    else if (booking.status === "expired") keep = stillOffered(room, booking, coupon, now) && (await isFree(tx, room.id, booking, now)) && (await couponLeft());
    else if (booking.status === "confirmed") keep = paidSoFar(all) + payment.amountPaise <= booking.totalPaise; // Else paid twice.

    const [updated] = await tx.update(payments).set({ paymentId, paidAt: now, status: keep ? "paid" : "refund_due", failure: null })
      .where(eq(payments.id, payment.id)).returning();
    let current = booking;
    if (keep && booking.status !== "confirmed") {
      // Another guest's finished hold may still be on file for these nights.
      await tx.update(bookings).set({ status: "expired" })
        .where(and(eq(bookings.roomId, room.id), eq(bookings.status, "held"), lte(bookings.holdExpiresAt, now), ne(bookings.id, booking.id)));
      [current] = await tx.update(bookings).set({ status: "confirmed", confirmedAt: now }).where(eq(bookings.id, booking.id)).returning();
    }
    const paidPaise = paidSoFar(all) + (keep ? payment.amountPaise : 0);
    await queueEmails(tx, { booking: current, room, paidPaise }, keep ? (payment.kind === "balance" ? "balance" : "confirmed") : "refund_due", updated);
    return updated;
  });
}

/** Whether a guest could book the same stay online now, at the same price. Otherwise an old unpaid order would keep an old price alive. */
function stillOffered(room: Room, booking: Booking, coupon: Coupon | undefined, now: Date) {
  return room.active && booking.guests <= room.maxGuests && booking.checkIn >= today(now)
    && !(coupon && couponProblem(coupon, booking.subtotalPaise, now))
    && priceStay(room.pricePaise, booking, coupon).totalPaise === booking.totalPaise;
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
    const [room] = await tx.select().from(rooms).where(eq(rooms.id, booking.roomId));
    await queueEmails(tx, { booking: updated, room, paidPaise: 0 }, "cancelled");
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
    const [{ booking, room }] = await tx.select({ booking: bookings, room: rooms }).from(bookings)
      .innerJoin(rooms, eq(bookings.roomId, rooms.id)).where(eq(bookings.id, payment.bookingId));
    const all = await tx.select().from(payments).where(eq(payments.bookingId, booking.id));
    await queueEmails(tx, { booking, room, paidPaise: paidSoFar(all) }, "refunded", payment);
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

async function describe(db: Tx, where: ReturnType<typeof eq>) {
  const [row] = await db.select({ booking: bookings, room: rooms }).from(bookings).innerJoin(rooms, eq(bookings.roomId, rooms.id)).where(where);
  if (!row) return null;
  const list = await paymentsFor(db, [row.booking.id]);
  const paidPaise = paidSoFar(list);
  return { ...row, payments: list, paidPaise, balancePaise: row.booking.totalPaise - paidPaise };
}
export type BookingDetails = NonNullable<Awaited<ReturnType<typeof describe>>>;

export const findByToken = (db: Tx, token: string) => describe(db, eq(bookings.token, token));
export const findById = (db: Tx, id: string) => describe(db, eq(bookings.id, id));

/** A guest's own bookings, newest stay first. Unpaid holds that ran out are left out. */
export async function bookingsOf(db: Tx, customerId: string) {
  const rows = await db.select({ booking: bookings, room: rooms }).from(bookings).innerJoin(rooms, eq(bookings.roomId, rooms.id))
    .where(eq(bookings.customerId, customerId)).orderBy(desc(bookings.checkIn), desc(bookings.createdAt));
  const all = await paymentsFor(db, rows.map((r) => r.booking.id));
  return rows
    .map((r) => ({ ...r, payments: all.filter((p) => p.bookingId === r.booking.id) }))
    .filter((r) => r.booking.status !== "expired" || r.payments.some((p) => p.paidAt));
}
