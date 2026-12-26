import { eq, isNotNull } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { GET as look } from "@/app/api/channels/sync/route";
import { openLocal, type Db } from "@/db";
import { bookedRooms, bookings, channelBlocks, channelBookings, channelSync, coupons, customers, emails, payments, rooms, roomTypes, type RoomType } from "@/db/schema";
import { cancelBooking, createClosure, createStaffBooking, createWebBooking, findById, moveRoom } from "@/lib/bookings";
import { channelState, syncChannels } from "@/lib/channels";
import { salesByDay } from "@/lib/sales";

const notices = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/email", async (original) => ({ ...(await original<object>()), sendNotice: async (subject: string) => void notices.push(subject) }));

// A stand-in for Beds24 that keeps bookings the way its documentation describes. Nothing here reaches the real one.
type Entry = Record<string, unknown> & { id: number; roomId: number; status: string; arrival: string; departure: string; changed: number };
let there: Entry[] = [];
let calls: string[] = [];
let broken: "" | "down" | "refuse" | "lose-answer" = "";
let clock = 0;
let nextId = 1;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const theirs = (roomId: number, arrival: string, departure: string, over: object = {}): Entry => {
  const entry = { id: nextId++, roomId, status: "confirmed", arrival, departure, numAdult: 2, numChild: 0, firstName: "Asha", lastName: "Rao", phone: "+91 90000 00000", price: 2500, channel: "agoda", apiReference: "AG-1", changed: clock, ...over };
  there.push(entry);
  return entry;
};
const change = (entry: Entry, over: object) => Object.assign(entry, over, { changed: clock });

async function beds24(input: string | URL | Request, init?: RequestInit) {
  const url = new URL(String(input));
  const path = url.pathname.replace("/v2", "");
  calls.push(`${init?.method ?? "GET"} ${path}`);
  if (broken === "down") throw new Error("offline");
  if (path === "/authentication/token") return reply({ token: "short", expiresIn: 3600 });
  if (new Headers(init?.headers).get("token") !== "short") return reply({ success: false, error: "Token not valid" }, 401);
  if (init?.method === "POST") {
    const list = JSON.parse(String(init.body)) as Partial<Entry>[];
    const answers = list.map((item) => {
      if (broken === "refuse") return { success: false, errors: [{ message: "room not found" }] };
      if (item.id) { change(there.find((e) => e.id === item.id)!, item); return { success: true, modified: {} }; }
      return { success: true, new: { id: theirs(item.roomId!, item.arrival!, item.departure!, { firstName: "", phone: "", price: 0, channel: "", apiReference: "", ...item }).id } };
    });
    return broken === "lose-answer" ? Promise.reject(new Error("cut off")) : reply(answers, 201);
  }
  const wanted = url.searchParams.getAll("status");
  const since = url.searchParams.get("modifiedFrom");
  const list = there.filter((e) => wanted.includes(e.status) && (!since || e.changed >= Date.parse(`${since}Z`)));
  const page = Number(url.searchParams.get("page") ?? 1);
  return reply({ success: true, pages: { nextPageExists: list.length > page * 2 }, data: list.slice((page - 1) * 2, page * 2) }); // Tiny pages, so paging is always used.
}

let db: Db;
let types: RoomType[];
const start = Date.parse("2027-01-01T06:00:00Z");
const stay = { checkIn: "2027-03-10", checkOut: "2027-03-12" };
/** Each exchange happens an hour after the last. */
const sync = async () => { clock += 3_600_000; return syncChannels(db, new Date(clock)); };
const staffBooking = async (number: string, over = {}) => {
  const [room] = await db.select().from(rooms).where(eq(rooms.number, number));
  return createStaffBooking(db, { roomIds: [room.id], ...stay, guests: 2, guestName: "Secret Name", phone: "12345678", totalPaise: 100000, ...over }, new Date(clock));
};
const closed = () => there.filter((e) => e.status === "black").map((e) => [e.roomId, e.arrival, e.departure]);
const ours = () => db.select().from(bookings).where(eq(bookings.source, "channel")).orderBy(bookings.createdAt);

beforeAll(async () => {
  vi.stubEnv("BEDS24_REFRESH_TOKEN", "long");
  vi.stubGlobal("fetch", beds24);
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = await openLocal();
  (globalThis as unknown as { gulistanDb: Promise<Db> }).gulistanDb = Promise.resolve(db);
  types = await db.select().from(roomTypes).orderBy(roomTypes.sort);
});
beforeEach(async () => {
  for (const table of [channelBlocks, channelBookings, channelSync, emails, payments, bookedRooms, coupons, bookings, customers]) await db.delete(table);
  for (const [i, type] of types.entries()) await db.update(roomTypes).set({ channelRoomId: type.hall ? null : 101 + i }).where(eq(roomTypes.id, type.id));
  there = []; calls = []; broken = ""; clock = start; notices.length = 0;
});

test("a booking on a travel site takes a room here, once, with its price and number", async () => {
  theirs(101, "2027-03-10", "2027-03-12");
  expect(await sync()).toBe("done");
  await sync();
  const [booking, ...more] = await ours();
  expect(more).toHaveLength(0);
  expect(booking).toMatchObject({ status: "confirmed", guestName: "Asha Rao", totalPaise: 250000, channel: "agoda", channelReference: "AG-1", ...stay });
  await expect(staffBooking("S1")).rejects.toThrow(/just taken/);
  expect((await salesByDay(db, "2027-03-10", "2027-03-10")).get("2027-03-10")?.roomPaise).toBe(125000);
  expect(closed()).toEqual([]); // Beds24 already counts it.
});

test("a booking here closes a room there without the guest's details, and cancelling opens it", async () => {
  const booking = await staffBooking("S1");
  await sync();
  await sync();
  expect(closed()).toEqual([[101, "2027-03-10", "2027-03-12"]]);
  expect(JSON.stringify(there)).not.toMatch(/Secret|12345678/);
  await cancelBooking(db, booking.id, 0);
  await sync();
  expect(closed()).toEqual([]);
  expect(await db.select().from(channelBlocks)).toHaveLength(0);
});

test("a guest who is still paying closes the room, and it opens when the time runs out", async () => {
  clock += 3_600_000 - 60_000;
  await createWebBooking(db, { rooms: [{ typeId: types[0].id, adults: 2, children: 0, bedding: false }], ...stay, guestName: "Web", email: "a@example.com", plan: "full", expectedPaise: 600000 }, new Date(clock));
  clock -= 3_600_000 - 60_000;
  await sync();
  expect(closed()).toHaveLength(1);
  await sync();
  expect(closed()).toHaveLength(0);
});

test("closed rooms count, but halls, unmatched types and switched-off rooms don't", async () => {
  const [s1, s2, , hall] = await db.select().from(rooms).orderBy(rooms.number);
  await createClosure(db, { roomId: s1.id, ...stay, reason: "Paint" });
  await createClosure(db, { roomId: s2.id, ...stay, reason: "Paint" });
  await createClosure(db, { roomId: hall.id, ...stay, reason: "Paint" });
  await db.update(roomTypes).set({ channelRoomId: null }).where(eq(roomTypes.id, types[1].id));
  await sync();
  expect(closed()).toEqual([[101, "2027-03-10", "2027-03-12"]]);
  await db.update(rooms).set({ active: false }).where(eq(rooms.id, s1.id));
  await sync();
  await db.update(rooms).set({ active: true }).where(eq(rooms.id, s1.id));
  expect(closed()).toEqual([]);
});

test("changes and cancellations on the travel site follow here", async () => {
  const entry = theirs(101, "2027-03-10", "2027-03-12");
  await sync();
  clock += 1000;
  change(entry, { arrival: "2027-03-11", departure: "2027-03-14", price: 9000, numAdult: 1 });
  await sync();
  let [booking] = await ours();
  expect(booking).toMatchObject({ checkIn: "2027-03-11", checkOut: "2027-03-14", totalPaise: 900000, guests: 1, status: "confirmed" });
  expect((await findById(db, booking.id))!.rooms[0]).toMatchObject({ checkIn: "2027-03-11", checkOut: "2027-03-14", status: "confirmed" });
  change(entry, { status: "cancelled" });
  await sync();
  [booking] = await ours();
  expect(booking.status).toBe("cancelled");
  await staffBooking("S1"); // Free again.
  await db.delete(channelBlocks);
});

test("a booking that finds no room is reported once and goes in when a room is free", async () => {
  const mine = await staffBooking("S1");
  theirs(101, "2027-03-11", "2027-03-13");
  await sync();
  await sync();
  const { problems } = await channelState(db);
  expect(problems.map((p) => p.problem)).toEqual([expect.stringMatching(/No Sample Deluxe is free/)]);
  expect(notices).toHaveLength(1);
  expect(await ours()).toHaveLength(0);
  const [s2] = await db.select().from(rooms).where(eq(rooms.number, "S2"));
  await moveRoom(db, (await findById(db, mine.id))!.rooms[0].id, s2.id);
  await sync();
  expect((await channelState(db)).problems).toHaveLength(0);
  expect(await ours()).toHaveLength(1);
  expect(closed()).toEqual([[102, "2027-03-10", "2027-03-12"]]); // The moved guest now closes the other type.
});

test("a changed stay with no room keeps its old dates here and is reported", async () => {
  await staffBooking("S1", { checkIn: "2027-03-12", checkOut: "2027-03-14" });
  const entry = theirs(101, "2027-03-10", "2027-03-12");
  await sync();
  change(entry, { departure: "2027-03-13" });
  await sync();
  expect((await ours())[0]).toMatchObject({ checkOut: "2027-03-12", status: "confirmed" });
  expect((await channelState(db)).problems[0].problem).toMatch(/still has its old dates/);
});

test("a travel site's guest moved to another type here closes that type there", async () => {
  theirs(101, "2027-03-10", "2027-03-12");
  await sync();
  const [booking] = await ours();
  const [s2] = await db.select().from(rooms).where(eq(rooms.number, "S2"));
  await moveRoom(db, (await findById(db, booking.id))!.rooms[0].id, s2.id);
  await sync();
  expect(closed()).toEqual([[102, "2027-03-10", "2027-03-12"]]);
});

test("cancelling a travel site's booking only here is reported until it is cancelled there", async () => {
  const entry = theirs(101, "2027-03-10", "2027-03-12");
  await sync();
  await cancelBooking(db, (await ours())[0].id, 0);
  await sync();
  expect((await channelState(db)).problems[0].problem).toMatch(/still open on Agoda/);
  change(entry, { status: "cancelled" });
  await sync();
  expect((await channelState(db)).problems).toHaveLength(0);
});

test("a type that isn't matched is reported, and works once it is", async () => {
  theirs(999, "2027-03-10", "2027-03-12");
  await sync();
  expect((await channelState(db)).problems[0].problem).toMatch(/isn't matched/);
  await db.update(roomTypes).set({ channelRoomId: 999 }).where(eq(roomTypes.id, types[2].id));
  await sync();
  expect(await ours()).toHaveLength(1);
});

test("a lost answer doesn't close the room twice", async () => {
  await staffBooking("S1");
  broken = "lose-answer";
  expect(await sync()).toBe("failed");
  broken = "";
  expect(await sync()).toBe("done");
  expect(closed()).toHaveLength(1);
  expect(await db.select().from(channelBlocks)).toHaveLength(1);
});

test("a room opened by hand at Beds24 is closed again while it is taken", async () => {
  await staffBooking("S1");
  await sync();
  change(there[0], { status: "cancelled" });
  await sync();
  expect(closed()).toHaveLength(1);
});

test("faults are shown, change nothing and are caught up on later", async () => {
  theirs(101, "2027-03-10", "2027-03-12");
  broken = "down";
  expect(await sync()).toBe("failed");
  expect((await channelState(db)).sync).toMatchObject({ error: "Beds24 didn't answer.", workedAt: null });
  broken = "";
  await sync();
  expect(await ours()).toHaveLength(1);
  await staffBooking("S3");
  broken = "refuse";
  expect(await sync()).toBe("failed");
  expect((await channelState(db)).sync.error).toMatch(/refused 1 of our changes: room not found/);
});

test("two exchanges never run together, and the public address does nothing without a key", async () => {
  theirs(101, "2027-03-10", "2027-03-12");
  clock += 3_600_000;
  const both = await Promise.all([syncChannels(db, new Date(clock)), syncChannels(db, new Date(clock))]);
  expect(both.sort()).toEqual(["busy", "done"]);
  vi.stubEnv("BEDS24_REFRESH_TOKEN", "");
  calls = [];
  expect((await look()).status).toBe(200);
  expect(calls).toEqual([]);
  vi.stubEnv("BEDS24_REFRESH_TOKEN", "long");
  expect(await db.select().from(channelBookings).where(isNotNull(channelBookings.bookingId))).toHaveLength(1);
});
