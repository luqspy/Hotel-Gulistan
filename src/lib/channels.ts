import { and, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, or } from "drizzle-orm";
import { after } from "next/server";
import { getDb, type Db } from "@/db";
import { bookedRooms, bookings, channelBlocks, channelBookings, channelSync, rooms, roomTypes, type ChannelBooking } from "@/db/schema";
import { ChannelError, channelsReady, readBookings, writeBookings, type Change, type RemoteBooking } from "./beds24";
import { BookingError, cancelBooking, changeChannelBooking, createChannelBooking, TAKEN } from "./bookings";
import { active } from "./catalogue";
import { formatDate, today } from "./dates";
import { sendNotice } from "./email";
import { printable } from "./request";

/**
 * Keeps this website and the travel sites from selling the same room. Every exchange does the same two things: bookings made on travel sites
 * are written here, where they take a real room, and every room taken here is closed there with a "black" entry that holds no guest details.
 * Both compare the whole picture, so running it twice, late or after a fault does no harm.
 */

const names: Record<string, string> = { booking: "Booking.com", agoda: "Agoda", goibibo: "Goibibo", airbnb: "Airbnb", expedia: "Expedia", trip: "Trip.com" };
/** Goibibo also sells through MakeMyTrip, which belongs to the same company. */
export const channelName = (channel: string | null) => (!channel || channel === "direct" ? "Beds24" : names[channel] ?? channel);

/** Marks our own entries at the channel manager, with the id of the row in booked_rooms. */
const MARK = "website:";
const HOUR = 3_600_000;
const LONGEST = 90_000;
const PAUSE = 10_000;

type Facts = Omit<ChannelBooking, "bookingId" | "settled" | "problem">;
const clean = (value: string, max: number) => printable(value).slice(0, max).trim();

function factsOf(b: RemoteBooking): Facts {
  const notes = [b.comments, b.email && `Email: ${b.email}`].filter(Boolean).join("\n");
  return {
    id: b.id, channel: clean(b.channel, 40) || "direct", reference: clean(b.apiReference, 100), cancelled: b.status === "cancelled",
    channelRoomId: b.roomId, rooms: Math.max(1, b.roomQty), checkIn: b.arrival, checkOut: b.departure,
    guests: b.numAdult + b.numChild, guestName: clean(`${b.firstName} ${b.lastName}`, 100) || "Name not given", phone: clean(b.phone || b.mobile, 25) || null, notes: clean(notes, 500) || null,
    totalPaise: Math.round(b.price * 100),
  };
}

const sameFacts = (a: Facts, b: Facts) => (Object.keys(b) as (keyof Facts)[]).every((k) => a[k] === b[k]);

/** Saves what the channel manager says before acting on it, so a fault later on loses nothing. */
async function save(db: Db, list: RemoteBooking[], day: string) {
  const known = new Map(list.length ? (await db.select().from(channelBookings).where(inArray(channelBookings.id, list.map((b) => b.id)))).map((r) => [r.id, r]) : []);
  for (const remote of list) {
    const facts = factsOf(remote);
    const old = known.get(facts.id);
    // Stays that are over, or were cancelled before we heard of them, never took a room here.
    if (!old && (facts.cancelled || facts.checkOut <= day)) continue;
    if (!old) await db.insert(channelBookings).values(facts);
    else if (!sameFacts(old, facts)) await db.update(channelBookings).set({ ...facts, settled: false }).where(eq(channelBookings.id, facts.id));
  }
}

/** Makes the booking here say the same as the travel site's. Returns why that can't be done, or null. */
async function settle(db: Db, row: ChannelBooking, day: string, now: Date): Promise<string | null> {
  const [booking] = row.bookingId ? await db.select().from(bookings).where(eq(bookings.id, row.bookingId)) : [];
  if (row.cancelled) {
    await db.transaction(async (tx) => {
      if (booking?.status === "confirmed") await cancelBooking(tx as unknown as Db, booking.id, 0, now);
      // If the travel site opens it again, it is a new booking here.
      await tx.update(channelBookings).set({ bookingId: null }).where(eq(channelBookings.id, row.id));
    });
    return null;
  }
  if (row.checkOut <= day) return null;
  const site = channelName(row.channel);
  if (booking && booking.status !== "confirmed") return `It was cancelled here but is still open on ${site}. Cancel it there too.`;
  const [type] = await db.select().from(roomTypes).where(and(eq(roomTypes.channelRoomId, row.channelRoomId), eq(roomTypes.removed, false)));
  if (!type) return "Its room type isn't matched to one on this website. Match it below.";
  const { guestName, guests, phone, notes, totalPaise, checkIn, checkOut, rooms: many } = row;
  const stay = { typeId: type.id, rooms: many, guestName, guests, phone, notes, totalPaise, checkIn, checkOut };
  try {
    if (booking) await changeChannelBooking(db, booking.id, stay, now);
    else {
      await db.transaction(async (tx) => {
        const made = await createChannelBooking(tx as unknown as Db, { ...stay, channel: row.channel, channelReference: row.reference }, now);
        await tx.update(channelBookings).set({ bookingId: made.id }).where(eq(channelBookings.id, row.id));
      });
    }
    return null;
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    if (error.message !== TAKEN) return error.message;
    return `No ${type.name} is free for these dates${booking ? ", so it still has its old dates here" : ""}. Move or cancel another booking, and this one goes in by itself.`;
  }
}

async function bringIn(db: Db, list: RemoteBooking[], now: Date) {
  const day = today(now);
  await save(db, list, day);
  // Cancelled by staff here, which the travel site doesn't know.
  const cancelledHere = db.select({ id: bookings.id }).from(bookings).where(ne(bookings.status, "confirmed"));
  await db.update(channelBookings).set({ settled: false }).where(and(eq(channelBookings.cancelled, false), gt(channelBookings.checkOut, day), inArray(channelBookings.bookingId, cancelledHere)));
  const news: ChannelBooking[] = [];
  for (const row of await db.select().from(channelBookings).where(eq(channelBookings.settled, false)).orderBy(channelBookings.id)) {
    const problem = await settle(db, row, day, now).catch((error) => {
      console.error(`Travel site booking ${row.id}`, error); // The others must still go in.
      return "Something went wrong while adding it. We keep trying, but check it yourself too.";
    });
    await db.update(channelBookings).set({ problem, settled: !problem }).where(eq(channelBookings.id, row.id));
    if (problem && problem !== row.problem) news.push({ ...row, problem });
  }
  for (const row of news) await tell(row);
}

/** Two guests may be expecting one room, so staff hear about it at once. */
async function tell(row: ChannelBooking) {
  try {
    await sendNotice(`Check a ${channelName(row.channel)} booking: ${row.guestName}, ${formatDate(row.checkIn)}`, row.problem!, [
      ["Guest", row.guestName], ["Booking number", row.reference || String(row.id)], ["Check-in", formatDate(row.checkIn)], ["Check-out", formatDate(row.checkOut)],
    ], "/staff/channels");
  } catch (error) {
    console.error("Could not email staff about a travel site booking", error); // The staff pages show it too.
  }
}

/** Rooms taken here that the channel manager can't know about, and so must be told. */
async function takenHere(db: Db, now: Date) {
  const rows = await db.select({ line: bookedRooms, source: bookings.source, typeId: rooms.typeId, channelRoomId: roomTypes.channelRoomId }).from(bookedRooms)
    .innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id)).innerJoin(rooms, eq(bookedRooms.roomId, rooms.id)).innerJoin(roomTypes, eq(rooms.typeId, roomTypes.id))
    // A room that is switched off isn't counted there either.
    .where(and(active(now), gt(bookedRooms.checkOut, today(now)), eq(rooms.active, true), eq(rooms.removed, false), isNotNull(roomTypes.channelRoomId)));
  // The channel manager took a travel site's guest off the type they booked. Moved to another type, they use up one of those as well.
  return new Map(rows.filter((r) => r.source !== "channel" || r.line.typeId !== r.typeId)
    .map(({ line, channelRoomId }) => [line.id, { roomId: channelRoomId!, arrival: line.checkIn, departure: line.checkOut }]));
}

async function sendOut(db: Db, seen: RemoteBooking[], now: Date) {
  const day = today(now);
  await db.delete(channelBlocks).where(lte(channelBlocks.checkOut, day)); // Over, so there is nothing left to open again.
  const wanted = await takenHere(db, now);
  const blocks = new Map((await db.select().from(channelBlocks)).map((b) => [b.lineId, b]));

  const extra: Change[] = [];
  for (const entry of seen) {
    const lineId = entry.custom1.startsWith(MARK) ? entry.custom1.slice(MARK.length) : "";
    if (!lineId) continue;
    const ours = blocks.get(lineId);
    if (entry.status === "cancelled") {
      // Somebody opened the room again at the channel manager. If it is still taken, it is closed again below.
      if (ours?.id === entry.id) { await db.delete(channelBlocks).where(eq(channelBlocks.id, entry.id)); blocks.delete(lineId); }
    } else if (!ours && wanted.has(lineId)) {
      // It was made there, but we stopped before writing its number down.
      const block = { id: entry.id, lineId, channelRoomId: entry.roomId, checkIn: entry.arrival, checkOut: entry.departure };
      await db.insert(channelBlocks).values(block);
      blocks.set(lineId, block);
    } else if (ours?.id !== entry.id && entry.departure > day) extra.push({ id: entry.id, status: "cancelled" });
  }

  const close: { lineId: string; change: Change }[] = [];
  for (const [lineId, want] of wanted) {
    const have = blocks.get(lineId);
    if (!have) close.push({ lineId, change: { ...want, status: "black", lastName: "Taken on the hotel website", custom1: `${MARK}${lineId}` } });
    else if (have.channelRoomId !== want.roomId || have.checkIn !== want.arrival || have.checkOut !== want.departure) close.push({ lineId, change: { id: have.id, ...want } });
  }
  const open = [...blocks.values()].filter((b) => !wanted.has(b.lineId));

  const refused: string[] = [];
  // Closing comes before opening, so a fault in between can only leave too few rooms on sale.
  for (let i = 0; i < close.length; i += 50) {
    const part = close.slice(i, i + 50);
    for (const [n, result] of (await writeBookings(part.map((c) => c.change))).entries()) {
      const { lineId } = part[n], want = wanted.get(lineId)!;
      if (result.error) { refused.push(result.error); continue; }
      const values = { channelRoomId: want.roomId, checkIn: want.arrival, checkOut: want.departure };
      await db.insert(channelBlocks).values({ id: result.id!, lineId, ...values }).onConflictDoUpdate({ target: channelBlocks.id, set: values });
    }
  }
  const undo: Change[] = [...open.map((b): Change => ({ id: b.id, status: "cancelled" })), ...extra];
  for (let i = 0; i < undo.length; i += 50) {
    for (const result of await writeBookings(undo.slice(i, i + 50))) {
      if (result.error) refused.push(result.error);
      else await db.delete(channelBlocks).where(eq(channelBlocks.id, result.id!));
    }
  }
  if (refused.length) throw new ChannelError(`Beds24 refused ${refused.length} of our changes: ${refused[0]}`);
}

/**
 * One full exchange. "busy" means another one is running or has only just ended; "off" that there is no key.
 * With `asked`, one that began after that moment is as good as a new one.
 */
export async function syncChannels(db: Db, now = new Date(), asked?: Date): Promise<"done" | "failed" | "busy" | "off"> {
  if (!channelsReady()) return "off";
  await db.insert(channelSync).values({ id: 1 }).onConflictDoNothing();
  const [before] = await db.select().from(channelSync);
  if (asked && before.startedAt && before.startedAt > asked) return "done";
  const [mine] = await db.update(channelSync).set({ startedAt: now, busyUntil: new Date(now.getTime() + LONGEST) })
    .where(or(isNull(channelSync.busyUntil), lt(channelSync.busyUntil, now))).returning();
  if (!mine) return "busy";
  let error: string | null = null;
  try {
    // A day further back than needed, whatever time zone the channel manager answers in. Reading a booking twice changes nothing.
    const seen = await readBookings(mine.workedAt ? new Date(mine.workedAt.getTime() - 24 * HOUR) : undefined);
    await bringIn(db, seen.filter((b) => !b.custom1.startsWith(MARK) && b.status !== "black"), now);
    await sendOut(db, seen, now);
  } catch (fault) {
    if (!(fault instanceof ChannelError)) console.error("Travel sites", fault);
    error = fault instanceof ChannelError ? fault.message : "Something went wrong on our side.";
  }
  await db.update(channelSync).set({ busyUntil: new Date(Date.now() + PAUSE), error, ...(error ? {} : { workedAt: now }) });
  return error ? "failed" : "done";
}

/** Call after anything that takes or frees a room. The visitor doesn't wait for it. */
export function syncSoon() {
  if (!channelsReady()) return;
  const asked = new Date();
  after(async () => {
    try {
      const db = await getDb();
      for (let attempt = 0; attempt < 4; attempt++) {
        if ((await syncChannels(db, new Date(), asked)) !== "busy") return;
        await new Promise((resolve) => setTimeout(resolve, PAUSE + 2000));
      }
    } catch (error) {
      console.error("Travel sites", error); // The next one, minutes later, does the same work.
    }
  });
}

/** For the staff pages. */
export async function channelState(db: Db) {
  const [[sync], problems] = await Promise.all([
    db.select().from(channelSync), db.select().from(channelBookings).where(and(isNotNull(channelBookings.problem), ne(channelBookings.settled, true))).orderBy(channelBookings.checkIn),
  ]);
  return { sync, problems };
}
