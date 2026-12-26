import { and, asc, count, desc, eq, gte, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { bookedRooms, bookings, payments, rooms, roomTypes } from "@/db/schema";
import { linesFor, paymentsFor } from "./bookings";
import { addDays, isDate, today } from "./dates";
import { hotel } from "./hotel";

/** Questions the staff pages ask. Nothing here changes data. */

export const bookingStates = { confirmed: "Confirmed", held: "Waiting for payment", cancelled: "Cancelled", expired: "Not paid in time" } as const;
export type BookingState = keyof typeof bookingStates;
export const moneyStates = ["Paid in full", "Advance paid", "Not paid", "Arranged with reception", "Refund being processed", "Refunded", "Part refunded", "Paid"] as const;

export type Filters = { q?: string; from?: string; to?: string; room?: string; status?: BookingState; money?: (typeof moneyStates)[number] };

/** Reads filters from a page address, ignoring anything that isn't valid. */
export function readFilters(query: Record<string, string | string[] | undefined>): Filters {
  const text = (key: string) => (typeof query[key] === "string" ? (query[key] as string).trim().slice(0, 100) || undefined : undefined);
  const from = text("from");
  const to = text("to");
  const status = text("status");
  const money = text("money");
  return {
    q: text("q"),
    room: text("room"),
    from: isDate(from) ? from : undefined,
    to: isDate(to) ? to : undefined,
    status: status && Object.hasOwn(bookingStates, status) ? (status as BookingState) : undefined,
    money: moneyStates.find((m) => m === money),
  };
}

export const filterQuery = (f: Filters) => new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => Boolean(e[1]))).toString();

/** The same rule as keptOf() in refunds.ts: a payment, less whatever went back or is owed back. */
const kept = (p: SQL) => sql`case when ${p}.status = 'paid' then ${p}.amount_paise
  when ${p}.status in ('refund_due', 'refund_pending', 'refund_failed', 'refunded') then ${p}.amount_paise - coalesce(${p}.refund_paise, ${p}.amount_paise) else 0 end`;
const paidPaise = sql<number>`coalesce((select sum(${kept(sql`p`)}) from payments p where p.booking_id = bookings.id), 0)::int`;
const hasPayment = (...states: string[]) => sql`exists (select 1 from payments p where p.booking_id = bookings.id and p.status in (${sql.join(states.map((s) => sql`${s}`), sql`, `)}))`;

/** The same rules as paymentStatus() in status.ts. A test keeps the two in step. */
const moneyState = sql<string>`case
  when bookings.status = 'confirmed' then case
    when bookings.total_paise = 0 then 'Arranged with reception'
    when ${paidPaise} >= bookings.total_paise then 'Paid in full'
    when ${paidPaise} > 0 then 'Advance paid'
    else 'Not paid' end
  when ${hasPayment("refund_due", "refund_pending", "refund_failed")} then 'Refund being processed'
  when ${hasPayment("refunded")} and ${paidPaise} > 0 then 'Part refunded'
  when ${hasPayment("refunded")} then 'Refunded'
  when ${paidPaise} > 0 then 'Paid'
  else 'Not paid' end`;

/** A hold that ran out counts as expired, even before the next guest's booking tidies it away. */
const state = (now: Date) => sql<BookingState>`case when bookings.status = 'held' and bookings.hold_expires_at <= ${now.toISOString()}::timestamptz then 'expired' else bookings.status end`;

/** Everything except room closures. */
const real = ne(bookings.source, "closure");

function matching(f: Filters, now: Date) {
  const conditions: (SQL | undefined)[] = [real];
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
    const digits = f.q.replace(/\D/g, "").slice(-10);
    conditions.push(or(
      sql`${bookings.reference} ilike ${like}`, sql`${bookings.guestName} ilike ${like}`, sql`${bookings.email} ilike ${like}`,
      digits.length >= 4 && !/[a-z@]/i.test(f.q) ? sql`regexp_replace(${bookings.phone}, '[^0-9]', '', 'g') like ${`%${digits}%`}` : undefined,
      sql`exists (select 1 from payments p where p.booking_id = bookings.id and (p.payment_id = ${f.q} or p.note = ${f.q}))`,
    ));
  }
  if (f.from) conditions.push(gte(bookings.checkIn, f.from));
  if (f.to) conditions.push(lte(bookings.checkIn, f.to));
  if (f.room) conditions.push(sql`exists (select 1 from booked_rooms br join rooms r on r.id = br.room_id where br.booking_id = bookings.id and r.number = ${f.room})`);
  if (f.status) conditions.push(sql`${state(now)} = ${f.status}`);
  if (f.money) conditions.push(sql`${moneyState} = ${f.money}`);
  return and(...conditions);
}

/** Adds each booking's rooms to it. */
async function withRooms<T extends { booking: { id: string } }>(db: Db, rows: T[]) {
  const lines = await linesFor(db, rows.map((r) => r.booking.id));
  return rows.map((r) => ({ ...r, rooms: lines.filter((l) => l.bookingId === r.booking.id) }));
}

export const PAGE = 25;

/** Without a page, every match comes back, for Excel. */
export async function searchBookings(db: Db, filters: Filters, page?: number, now = new Date()) {
  const where = matching(filters, now);
  const query = db.select({ booking: bookings, state: state(now), money: moneyState, paidPaise }).from(bookings).where(where).orderBy(desc(bookings.checkIn), desc(bookings.createdAt), asc(bookings.id)).$dynamic();
  const [rows, [{ n }]] = await Promise.all([
    page === undefined ? query : query.limit(PAGE).offset((page - 1) * PAGE),
    db.select({ n: count() }).from(bookings).where(where),
  ]);
  return { total: n, rows: (await withRooms(db, rows)).map((r) => ({ ...r, balancePaise: r.booking.status === "confirmed" ? r.booking.totalPaise - r.paidPaise : 0 })) };
}
export type FoundBooking = Awaited<ReturnType<typeof searchBookings>>["rows"][number];

/** Search results with every payment, for Excel. */
export async function exportRows(db: Db, filters: Filters, now = new Date()) {
  const { rows } = await searchBookings(db, filters, undefined, now);
  const all = new Map<string, Awaited<ReturnType<typeof paymentsFor>>>();
  for (const p of await paymentsFor(db, rows.map((r) => r.booking.id))) all.set(p.bookingId, [...(all.get(p.bookingId) ?? []), p]);
  return rows.map((r) => ({ ...r, payments: all.get(r.booking.id) ?? [] }));
}

/** Every room the hotel has now, with its type's name. */
export const listRooms = (db: Db) =>
  db.select({ id: rooms.id, number: rooms.number, active: rooms.active, name: roomTypes.name, typeId: rooms.typeId, hall: roomTypes.hall }).from(rooms)
    .innerJoin(roomTypes, eq(rooms.typeId, roomTypes.id)).where(eq(rooms.removed, false)).orderBy(asc(roomTypes.sort), asc(rooms.sort), asc(rooms.number));

const DAYS_AHEAD = 7;

/** The numbers on the dashboard. The four room groups always add up to the total. Halls are not rooms, so they are listed apart. */
export async function snapshot(db: Db, now = new Date()) {
  const day = today(now);
  const soon = addDays(day, DAYS_AHEAD);
  const [places, tonight, arrivals, departures, [totals], [revenue]] = await Promise.all([
    listRooms(db),
    db.select({ roomId: bookedRooms.roomId, source: bookings.source, checkIn: bookings.checkIn }).from(bookedRooms).innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id))
      .where(and(lte(bookedRooms.checkIn, day), sql`${bookedRooms.checkOut} > ${day}`, or(eq(bookings.status, "confirmed"), sql`${state(now)} = 'held'`))),
    searchWhere(db, and(gte(bookings.checkIn, day), lt(bookings.checkIn, soon)), asc(bookings.checkIn)),
    searchWhere(db, and(gte(bookings.checkOut, day), lt(bookings.checkOut, soon)), asc(bookings.checkOut)),
    db.select({
      bookings: sql<number>`count(*) filter (where ${bookings.status} in ('confirmed', 'cancelled'))::int`,
      cancelled: sql<number>`count(*) filter (where ${bookings.status} = 'cancelled')::int`,
      owedPaise: sql<number>`coalesce(sum(${bookings.totalPaise} - ${paidPaise}) filter (where ${bookings.status} = 'confirmed' and ${bookings.totalPaise} > 0), 0)::float8`,
    }).from(bookings).where(real),
    db.select({ paise: sql<number>`coalesce(sum(${kept(sql`payments`)}), 0)::float8` }).from(payments),
  ]);
  const use = new Map(tonight.map((t) => [t.roomId, t.source === "closure" ? "closed" : t.checkIn === day ? "reserved" : "occupied"] as const));
  const groups = { available: 0, occupied: 0, reserved: 0, closed: 0 };
  const allRooms = places.filter((r) => !r.hall);
  const halls = places.filter((r) => r.hall).map((r) => ({ name: r.name, free: r.active && !use.has(r.id) }));
  for (const room of allRooms) groups[use.get(room.id) ?? (room.active ? "available" : "closed")] += 1;
  return { rooms: allRooms.length, ...groups, halls, arrivals, departures, daysAhead: DAYS_AHEAD, ...totals, revenuePaise: revenue.paise };
}

const searchWhere = async (db: Db, where: SQL | undefined, order: SQL) =>
  withRooms(db, await db.select({ booking: bookings, paidPaise }).from(bookings)
    .where(and(real, eq(bookings.status, "confirmed"), where)).orderBy(order, asc(bookings.createdAt)).limit(100));

/** Who is in each room on each night, for the availability page. */
export async function roomNights(db: Db, from: string, days: number, now = new Date()) {
  const to = addDays(from, days);
  const [allRooms, stays] = await Promise.all([
    listRooms(db),
    db.select({ roomId: bookedRooms.roomId, checkIn: bookedRooms.checkIn, checkOut: bookedRooms.checkOut, booking: bookings }).from(bookedRooms).innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id))
      .where(and(lt(bookedRooms.checkIn, to), sql`${bookedRooms.checkOut} > ${from}`, or(eq(bookings.status, "confirmed"), sql`${state(now)} = 'held'`))),
  ]);
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  return { dates, rooms: allRooms.map((room) => ({ room, nights: dates.map((d) => stays.find((s) => s.roomId === room.id && s.checkIn <= d && s.checkOut > d)?.booking ?? null) })) };
}

export type Month = { month: string; bookings: number; cancelled: number; full: number; advance: number; revenuePaise: number; occupancy: number };

/** Monthly figures for the charts, ending with this month. Months are the hotel's, not the server's. */
export async function trends(db: Db, months: number, now = new Date()) {
  const thisMonth = today(now).slice(0, 7);
  const [year, month] = thisMonth.split("-").map(Number);
  const keys = Array.from({ length: months }, (_, i) => new Date(Date.UTC(year, month - months + i, 1)).toISOString().slice(0, 7));
  const start = `${keys[0]}-01`;
  const end = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const inZone = (column: SQL | typeof bookings.createdAt | typeof bookings.cancelledAt | typeof payments.paidAt) => sql<string>`to_char(${column} at time zone '${sql.raw(hotel.timeZone)}', 'YYYY-MM')`;
  const made = inZone(bookings.createdAt);
  const cancelledIn = inZone(bookings.cancelledAt);
  const paidIn = inZone(payments.paidAt);
  const placed = and(real, sql`${bookings.status} in ('confirmed', 'cancelled')`);
  const [placedRows, cancelledRows, moneyRows, stays, byRoom, [{ open }]] = await Promise.all([
    db.select({ month: made, plan: bookings.plan, source: bookings.source, n: count() }).from(bookings).where(and(placed, sql`${made} >= ${keys[0]}`)).groupBy(sql`1`, bookings.plan, bookings.source),
    db.select({ month: cancelledIn, n: count() }).from(bookings).where(and(real, eq(bookings.status, "cancelled"), sql`${cancelledIn} >= ${keys[0]}`)).groupBy(sql`1`),
    db.select({ month: paidIn, paise: sql<number>`sum(${kept(sql`payments`)})::float8` }).from(payments).where(sql`${paidIn} >= ${keys[0]}`).groupBy(sql`1`),
    db.select({ checkIn: bookings.checkIn, checkOut: bookings.checkOut }).from(bookedRooms).innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id)).innerJoin(roomTypes, eq(bookedRooms.typeId, roomTypes.id))
      .where(and(real, eq(roomTypes.hall, false), eq(bookings.status, "confirmed"), lt(bookings.checkIn, end), sql`${bookings.checkOut} > ${start}`)),
    db.select({ room: rooms.number, n: sql<number>`count(${bookings.id})::int` }).from(rooms).innerJoin(roomTypes, eq(rooms.typeId, roomTypes.id))
      .leftJoin(bookedRooms, eq(bookedRooms.roomId, rooms.id)).leftJoin(bookings, and(eq(bookedRooms.bookingId, bookings.id), placed, sql`${made} >= ${keys[0]}`))
      .where(and(eq(rooms.removed, false), eq(roomTypes.hall, false))).groupBy(rooms.id, roomTypes.sort).orderBy(asc(roomTypes.sort), asc(rooms.sort), asc(rooms.number)),
    db.select({ open: count() }).from(rooms).innerJoin(roomTypes, eq(rooms.typeId, roomTypes.id)).where(and(eq(rooms.active, true), eq(rooms.removed, false), eq(roomTypes.hall, false))),
  ]);

  const nights = new Map<string, number>();
  for (const s of stays) {
    for (let d = s.checkIn < start ? start : s.checkIn; d < s.checkOut && d < end; d = addDays(d, 1)) nights.set(d.slice(0, 7), (nights.get(d.slice(0, 7)) ?? 0) + 1);
  }
  const sum = (rows: { month: string; n: number }[], key: string) => rows.reduce((t, r) => (r.month === key ? t + r.n : t), 0);
  const list: Month[] = keys.map((key) => {
    const [y, m] = key.split("-").map(Number);
    const possible = open * new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      month: key,
      bookings: sum(placedRows, key),
      cancelled: sum(cancelledRows, key),
      full: sum(placedRows.filter((r) => r.source === "web" && r.plan === "full"), key),
      advance: sum(placedRows.filter((r) => r.source === "web" && r.plan === "advance"), key),
      revenuePaise: moneyRows.find((r) => r.month === key)?.paise ?? 0,
      occupancy: possible ? Math.round((1000 * (nights.get(key) ?? 0)) / possible) / 10 : 0,
    };
  });
  return { months: list, rooms: byRoom, openRooms: open };
}
