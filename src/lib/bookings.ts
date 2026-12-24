import { randomBytes, randomInt } from "node:crypto";
import { and, asc, eq, gt, lt, ne, or } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, roomTypes, type Booking, type RoomType } from "@/db/schema";
import { addDays, nightsBetween } from "./dates";
import { queueBookingEmails } from "./email";
import { HOLD_MINUTES } from "./hotel";

type Tx = Pick<Db, "select" | "insert" | "update">;
type Stay = { checkIn: string; checkOut: string };

export class BookingError extends Error {}

/** Rooms of one type still free on every night of the stay. */
async function freeRooms(tx: Tx, room: RoomType, stay: Stay, now: Date, ignoreId?: string) {
  const taken = await tx
    .select({ checkIn: bookings.checkIn, checkOut: bookings.checkOut, rooms: bookings.rooms })
    .from(bookings)
    .where(
      and(
        eq(bookings.roomTypeId, room.id),
        lt(bookings.checkIn, stay.checkOut),
        gt(bookings.checkOut, stay.checkIn),
        or(eq(bookings.status, "confirmed"), and(eq(bookings.status, "held"), gt(bookings.holdExpiresAt, now))),
        ignoreId ? ne(bookings.id, ignoreId) : undefined,
      ),
    );
  let busiest = 0;
  for (let night = stay.checkIn; night < stay.checkOut; night = addDays(night, 1)) {
    const used = taken.reduce((n, b) => (b.checkIn <= night && night < b.checkOut ? n + b.rooms : n), 0);
    busiest = Math.max(busiest, used);
  }
  return Math.max(0, room.inventory - busiest);
}

export const listRooms = (db: Tx) =>
  db.select().from(roomTypes).where(eq(roomTypes.active, true)).orderBy(asc(roomTypes.sort));

export async function availability(db: Tx, stay: Stay, now = new Date()) {
  const rooms = await listRooms(db);
  return Promise.all(rooms.map(async (room) => ({ room, free: await freeRooms(db, room, stay, now) })));
}

/** Locks the room type so two guests can't take the last room at the same moment. */
async function lockRoom(tx: Tx, id: string) {
  const [room] = await tx.select().from(roomTypes).where(eq(roomTypes.id, id)).for("update");
  if (!room) throw new BookingError("That room doesn't exist.");
  return room;
}

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newReference = () => `GUL-${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`;

export type NewBooking = Stay & {
  roomTypeId: string;
  rooms: number;
  guests: number;
  guestName: string;
  email?: string;
  phone?: string;
  notes?: string;
};

/** Web bookings start as a short hold while the guest pays; staff bookings are confirmed at once. */
export async function createBooking(db: Db, input: NewBooking, source: "web" | "staff", now = new Date()) {
  return db.transaction(async (tx) => {
    const room = await lockRoom(tx, input.roomTypeId);
    if (source === "web" && !room.active) throw new BookingError("That room can't be booked online right now.");
    if (source === "web" && input.guests > room.maxGuests * input.rooms) {
      throw new BookingError(`This room sleeps up to ${room.maxGuests}. Add a room or call reception.`);
    }
    if ((await freeRooms(tx, room, input, now)) < input.rooms) {
      throw new BookingError("Those dates were just taken. Please choose other dates or another room.");
    }
    const web = source === "web";
    const [booking] = await tx
      .insert(bookings)
      .values({
        ...input,
        token: randomBytes(24).toString("base64url"),
        reference: newReference(),
        totalPaise: web ? room.pricePaise * input.rooms * nightsBetween(input.checkIn, input.checkOut) : 0,
        status: web ? "held" : "confirmed",
        source,
        holdExpiresAt: web ? new Date(now.getTime() + HOLD_MINUTES * 60_000) : null,
        confirmedAt: web ? null : now,
      })
      .returning();
    return booking;
  });
}

export async function attachOrder(db: Db, id: string, orderId: string, provider: "razorpay" | "demo") {
  await db.update(bookings).set({ orderId, paymentProvider: provider }).where(eq(bookings.id, id));
}

/** Frees the room. The order stays on file, so a payment already on its way is still matched. */
export async function releaseHold(db: Db, token: string, now = new Date()) {
  await db
    .update(bookings)
    .set({ holdExpiresAt: now })
    .where(and(eq(bookings.token, token), eq(bookings.status, "held"), gt(bookings.holdExpiresAt, now)));
}

/**
 * Records a captured payment. Safe to call repeatedly: the browser and the webhook
 * both report the same payment, in either order.
 */
export async function confirmPayment(db: Db, orderId: string, paymentId: string, now = new Date()): Promise<Booking | null> {
  return db.transaction(async (tx) => {
    const [found] = await tx.select().from(bookings).where(eq(bookings.orderId, orderId));
    if (!found) return null;
    const room = await lockRoom(tx, found.roomTypeId);
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, found.id)).for("update");
    if (booking.paymentId) return booking;

    const holdActive = booking.holdExpiresAt !== null && booking.holdExpiresAt > now;
    const canStay =
      booking.status === "held" &&
      (holdActive || (await freeRooms(tx, room, booking, now, booking.id)) >= booking.rooms);

    const [updated] = await tx
      .update(bookings)
      .set({ paymentId, status: canStay ? "confirmed" : "needs_refund", confirmedAt: canStay ? now : null })
      .where(eq(bookings.id, booking.id))
      .returning();
    await queueBookingEmails(tx, updated, room.name, canStay ? "confirmed" : "needs_refund");
    return updated;
  });
}

/** Cancels, and with `refund` also claims the refund so it can only be started once at a time. */
export async function cancelBooking(db: Db, id: string, refund: boolean, now = new Date()): Promise<Booking> {
  return db.transaction(async (tx) => {
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
    if (!booking) throw new BookingError("Booking not found.");
    const refundable = booking.paymentId && (!booking.refundStatus || booking.refundStatus === "failed");
    if (refund && !refundable) throw new BookingError("There is no payment to refund, or it is already refunded.");
    if (!refund && booking.status !== "confirmed") throw new BookingError("Only a confirmed booking can be cancelled.");

    const [updated] = await tx
      .update(bookings)
      .set({
        status: "cancelled",
        cancelledAt: booking.cancelledAt ?? now,
        ...(refund ? { refundStatus: "pending" as const } : {}),
      })
      .where(eq(bookings.id, id))
      .returning();
    return updated;
  });
}

export async function finishCancellation(db: Db, id: string, refund: { id: string } | "failed" | "none") {
  return db.transaction(async (tx) => {
    if (refund !== "none") {
      await tx
        .update(bookings)
        .set(refund === "failed" ? { refundStatus: "failed" } : { refundStatus: "done", refundId: refund.id })
        .where(eq(bookings.id, id));
    }
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id));
    if (refund !== "failed" && booking.email) {
      const [room] = await tx.select().from(roomTypes).where(eq(roomTypes.id, booking.roomTypeId));
      await queueBookingEmails(tx, booking, room.name, "cancelled");
    }
    return booking;
  });
}

export async function findByToken(db: Db, token: string) {
  const [row] = await db
    .select({ booking: bookings, room: roomTypes })
    .from(bookings)
    .innerJoin(roomTypes, eq(bookings.roomTypeId, roomTypes.id))
    .where(eq(bookings.token, token));
  return row ?? null;
}
