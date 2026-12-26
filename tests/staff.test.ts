import { and, desc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { openLocal, type Db } from "@/db";
import { auditLog, bookedRooms, bookings, coupons, customers, payments, rooms, roomTypes, sales, staff, staffSessions, type Room } from "@/db/schema";
import * as accounts from "@/app/staff/account-actions";
import * as desk from "@/app/staff/actions";
import { GET as download } from "@/app/staff/export/route";
import { GET as servePhoto } from "@/app/photos/[id]/route";
import { cancelBooking, createStaffBooking, findById } from "@/lib/bookings";
import { availability, freeRooms } from "@/lib/catalogue";
import { addDays, today } from "@/lib/dates";
import { exportRows, readFilters, searchBookings, snapshot, trends } from "@/lib/desk";
import { keptOf } from "@/lib/refunds";
import { salesByDay } from "@/lib/sales";
import { currentStaff, passwordMatches, type Role } from "@/lib/staff";
import { paymentStatus } from "@/lib/status";

const browser = vi.hoisted(() => ({ jar: new Map<string, string>(), ip: 0, refunds: [] as string[], sent: [] as [number | null, string][], refuse: false }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": `10.0.0.${browser.ip}` }),
  cookies: async () => ({
    get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name)! } : undefined),
    set: (name: string, value: string) => void browser.jar.set(name, value),
    delete: (name: string) => void browser.jar.delete(name),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`to ${to}`); } }));
vi.mock("@/lib/email", async (original) => ({ ...(await original<object>()), deliver: async () => {} }));
vi.mock("@/lib/payments", async (original) => ({
  ...(await original<object>()),
  refundPayment: async (id: string, part: number | null, key: string) => { browser.sent.push([part, key]); if (browser.refuse) throw new Error("no"); browser.refunds.push(id); return { id: `rfnd_${id}`, done: true }; },
}));

let db: Db;
let room: Room;
const jars = {} as Record<Role, Map<string, string>>;
const PASSWORD = "correct horse battery";
const form = (values: Record<string, string | number>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, String(v));
  return f;
};
const as = (role?: Role) => { browser.jar = role ? jars[role] : new Map(); };
const day = (n: number) => addDays(today(), n);
const latest = async () => (await db.select().from(auditLog).orderBy(desc(auditLog.at)).limit(1))[0];

beforeAll(async () => {
  vi.stubEnv("STAFF_PASSWORD", "setup password 1");
  db = await openLocal();
  (globalThis as unknown as { gulistanDb: Promise<Db> }).gulistanDb = Promise.resolve(db);
  [room] = await db.select().from(rooms).orderBy(rooms.sort);

  const owner = { name: "Olive", email: "Owner@Example.com", password: PASSWORD };
  as();
  expect((await accounts.setUp({}, form({ ...owner, setup: "guess" }))).error).toMatch(/setup password/);
  expect((await accounts.setUp({}, form({ ...owner, setup: "setup password 1", password: "short" }))).error).toMatch(/12 characters/);
  await expect(accounts.setUp({}, form({ ...owner, setup: "setup password 1" }))).rejects.toThrow("to /staff");
  jars.owner = browser.jar;
  for (const role of ["manager", "reception"] as const) {
    as("owner");
    expect((await accounts.addStaff({}, form({ name: role, email: `${role}@example.com`, password: PASSWORD, role }))).done).toBeTruthy();
    as();
    await expect(accounts.login({}, form({ email: ` ${role.toUpperCase()}@example.com`, password: PASSWORD }))).rejects.toThrow("to /staff");
    jars[role] = browser.jar;
  }
}, 60_000);
beforeEach(() => { browser.ip += 1; browser.refuse = false; });

async function paidOnline(checkIn: number, status: "paid" | "refund_due" = "paid") {
  const [customer] = await db.insert(customers).values({ email: `g${checkIn}@example.com` }).returning();
  const [b] = await db.insert(bookings).values({
    token: `t${checkIn}`, reference: `GUL-${checkIn}`, customerId: customer.id, checkIn: day(checkIn), checkOut: day(checkIn + 1), guests: 2,
    guestName: "Web Guest", email: customer.email, phone: "+91 98765 43210", plan: "advance", subtotalPaise: 300000, totalPaise: 300000, status: "confirmed", source: "web", confirmedAt: new Date(),
  }).returning();
  await db.insert(bookedRooms).values({ ...b, id: undefined, bookingId: b.id, roomId: room.id, typeId: room.typeId });
  const [p] = await db.insert(payments).values({ bookingId: b.id, kind: "advance", amountPaise: 90000, orderId: `o${checkIn}`, paymentId: `pay_${checkIn}`, status, paidAt: new Date() }).returning();
  return { booking: b, payment: p };
}

test("setup works once, and passwords are stored only as Argon2id", async () => {
  as();
  expect((await accounts.setUp({}, form({ name: "Eve", email: "eve@example.com", password: PASSWORD, setup: "setup password 1" }))).error).toMatch(/already an owner/);
  const people = await db.select().from(staff);
  expect(people).toHaveLength(3);
  for (const p of people) {
    expect(p.passwordHash).toMatch(/^argon2id\$/);
    expect(p.passwordHash).not.toContain(PASSWORD);
  }
  expect(await passwordMatches(PASSWORD, people[0].passwordHash)).toBe(true);
  expect(await passwordMatches(`${PASSWORD}.`, people[0].passwordHash)).toBe(false);
  // The database holds a hash of the session, never the cookie itself.
  const cookie = [...jars.owner.values()][0];
  expect((await db.select().from(staffSessions)).some((s) => s.tokenHash === cookie)).toBe(false);
});

test("guessing gets the same answer for everyone, then is stopped", async () => {
  as();
  const wrong = await accounts.login({}, form({ email: "owner@example.com", password: "wrong wrong wrong" }));
  expect(await accounts.login({}, form({ email: "nobody@example.com", password: "wrong wrong wrong" }))).toEqual(wrong);
  // From a different computer each time, one account still locks.
  const { rateLimits } = await import("@/db/schema");
  const tries = async (email: string) => (await db.select().from(rateLimits).where(eq(rateLimits.key, `staff-login-as:${email}`)))[0]?.count;
  let last: desk.FormState = {};
  // One computer is stopped at ten, and what it tries after that isn't held against the account.
  for (let i = 0; i < 14; i++) last = await accounts.login({}, form({ email: "target@example.com", password: "x" }));
  expect(last.error).toMatch(/Too many/);
  expect(await tries("target@example.com")).toBeLessThanOrEqual(10);
  // Spaces that survive the length cut don't start a new count.
  browser.ip += 1;
  await accounts.login({}, form({ email: `spaces@example.com${" ".repeat(200)}z`, password: "x" }));
  expect(await tries("spaces@example.com")).toBe(1);
  await db.update(rateLimits).set({ count: 60 }).where(eq(rateLimits.key, "staff-login-as:target@example.com"));
  browser.ip += 1;
  expect((await accounts.login({}, form({ email: "target@example.com", password: "x" }))).error).toMatch(/Too many/);
});

test("a password reset beats a sign-in or a password change that was already under way", async () => {
  as("owner");
  const email = "race@example.com";
  const old = "old password 12345";
  await accounts.addStaff({}, form({ name: "Racer", email, password: old, role: "reception" }));
  const [person] = await db.select().from(staff).where(eq(staff.email, email));
  as();
  await expect(accounts.login({}, form({ email, password: old }))).rejects.toThrow("to /staff");
  const theirs = browser.jar;
  // The reset lands while the slow password check is running.
  const reset = () => db.transaction(async (tx) => {
    await tx.update(staff).set({ passwordHash: "argon2id$8$1$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA" }).where(eq(staff.id, person.id));
    await tx.delete(staffSessions).where(eq(staffSessions.staffId, person.id));
  });
  const during = async (work: () => Promise<unknown>) => {
    const running = work().catch((e: Error) => e);
    await new Promise((done) => setTimeout(done, 5));
    await reset();
    return running;
  };
  browser.jar = theirs;
  await during(() => accounts.changePassword({}, form({ current: old, password: "their new password 1" })));
  const [after] = await db.select().from(staff).where(eq(staff.id, person.id));
  expect(after.passwordHash).toMatch(/^argon2id\$8/);
  await db.update(staff).set({ passwordHash: person.passwordHash }).where(eq(staff.id, person.id));
  as();
  await during(() => accounts.login({}, form({ email, password: old })));
  expect(await db.select().from(staffSessions).where(eq(staffSessions.staffId, person.id))).toEqual([]);
});

test("every action checks who is asking", async () => {
  const none = form({});
  const levels: [Role, ((s: desk.FormState, f: FormData) => Promise<desk.FormState>)[]][] = [
    ["reception", [desk.cancel, desk.takePayment, desk.editDetails, desk.changeRoom, desk.addBooking, accounts.changePassword]],
    ["manager", [desk.refund, desk.removePayment, desk.closeRoom, desk.openRoom, desk.saveRoom, desk.removeRoom, desk.saveType, desk.removeType, desk.saveExtras, desk.addPhoto, desk.changePhoto, desk.saveCoupon, desk.deleteCoupon]],
    ["owner", [accounts.addStaff, accounts.updateStaff]],
  ];
  const order: Role[] = ["reception", "manager", "owner"];
  for (const [needed, actions] of levels) {
    for (const action of actions) {
      as();
      await expect(action({}, none), action.name).rejects.toThrow("to /staff/login");
      for (const role of order) {
        as(role);
        if (order.indexOf(role) < order.indexOf(needed)) await expect(action({}, none), `${role} ${action.name}`).rejects.toThrow(/to \/staff$/);
        else expect((await action({}, none)).error, `${role} ${action.name}`).toBeTruthy();
      }
    }
  }
  as("reception");
  await expect(desk.cancel({}, form({ id: crypto.randomUUID(), share: 100 }))).rejects.toThrow(/to \/staff$/);
  await expect(download(new Request("http://localhost/staff/export"))).rejects.toThrow(/to \/staff$/);
  as();
  await expect(download(new Request("http://localhost/staff/export"))).rejects.toThrow("to /staff/login");
  await expect(desk.retryEmails()).rejects.toThrow("to /staff/login");
});

test("switching someone off, or a new password, ends their session at once", async () => {
  as("owner");
  await accounts.addStaff({}, form({ name: "Temp", email: "temp@example.com", password: PASSWORD, role: "manager" }));
  const [temp] = await db.select().from(staff).where(eq(staff.email, "temp@example.com"));
  const signIn = async (password: string) => { as(); await accounts.login({}, form({ email: temp.email, password })).catch(() => {}); return browser.jar; };
  const jar = await signIn(PASSWORD);
  expect((await currentStaff())?.id).toBe(temp.id);

  as("owner");
  await accounts.updateStaff({}, form({ id: temp.id, role: "reception", active: "on" }));
  browser.jar = jar;
  await expect(desk.saveRoom({}, form({}))).rejects.toThrow(/to \/staff$/); // the new role applies already
  as("owner");
  await accounts.updateStaff({}, form({ id: temp.id, role: "reception", active: "on", password: "another long password" }));
  browser.jar = jar;
  expect(await currentStaff()).toBeNull();
  const again = await signIn("another long password");
  expect((await currentStaff())?.id).toBe(temp.id);
  as("owner");
  await accounts.updateStaff({}, form({ id: temp.id, role: "reception" }));
  expect((await latest()).detail).toBe("switched off");
  browser.jar = again;
  expect(await currentStaff()).toBeNull();
  await signIn("another long password");
  expect(await currentStaff()).toBeNull();

  as("owner");
  const me = (await currentStaff())!;
  expect((await accounts.updateStaff({}, form({ id: me.id, role: "reception" }))).error).toMatch(/another owner/);
});

test("desk money: never more than is owed, counted in the balance, and recorded", async () => {
  as("reception");
  const { booking } = await paidOnline(20);
  const pay = (amount: number) => desk.takePayment({}, form({ id: booking.id, amount, method: "cash" }));
  expect((await pay(2101)).error).toMatch(/Only ₹2,100/);
  expect((await pay(0)).error).toBeTruthy();
  expect((await pay(-5)).error).toBeTruthy();
  expect((await pay(100)).done).toBeTruthy();
  // Two people pressing the button together can't both take the last ₹2,000.
  const both = await Promise.all([pay(2000), pay(2000)]);
  expect(both.filter((r) => r.done)).toHaveLength(1);
  const found = (await findById(db, booking.id))!;
  expect([found.balancePaise, paymentStatus(found)]).toEqual([0, "Paid in full"]);
  expect(await latest()).toMatchObject({ staffName: "reception", action: "Took a payment at the desk", detail: "₹2,000, Cash", bookingId: booking.id });

  as("manager");
  const online = found.payments.find((p) => p.method === "razorpay")!;
  expect((await desk.removePayment({}, form({ id: online.id }))).error).toMatch(/desk/);
  await desk.removePayment({}, form({ id: found.payments.find((p) => p.amountPaise === 10000)!.id }));
  expect((await findById(db, booking.id))!.balancePaise).toBe(10000);
});

test("cancelling with a refund sends online money back and leaves desk money to hand over", async () => {
  as("manager");
  const { booking } = await paidOnline(22);
  await desk.takePayment({}, form({ id: booking.id, amount: 500, method: "upi", note: "UPI-1" }));
  expect((await desk.cancel({}, form({ id: booking.id, share: 100 }))).done).toMatch(/refunded online.*hand back ₹500/);
  expect(browser.refunds).toEqual(["pay_22"]);
  let list = (await findById(db, booking.id))!.payments;
  expect(list.map((p) => [p.method, p.status])).toEqual([["razorpay", "refunded"], ["upi", "refund_due"]]);
  const cash = list[1].id;
  expect((await desk.refund({}, form({ id: cash }))).done).toMatch(/handed back/);
  expect((await desk.refund({}, form({ id: cash }))).error).toBeTruthy(); // not twice
  expect(browser.refunds).toHaveLength(1);
  list = (await findById(db, booking.id))!.payments;
  expect(list[1].status).toBe("refunded");

  browser.refuse = true;
  const other = await paidOnline(24);
  expect((await desk.cancel({}, form({ id: other.booking.id, share: 100 }))).error).toMatch(/didn't go through/);
  expect((await latest()).action).toMatch(/failed/);
});

test("a closed room can't be booked until it is opened, and isn't counted as a booking", async () => {
  as("manager");
  const stay = { checkIn: day(40), checkOut: day(45) };
  const before = await snapshot(db);
  expect((await desk.closeRoom({}, form({ roomId: room.id, reason: "Painting", ...stay }))).done).toBeTruthy();
  expect((await freeRooms(db, stay)).some((r) => r.id === room.id)).toBe(false);
  as("reception");
  expect((await desk.addBooking({}, form({ roomId: room.id, guests: 1, guestName: "Late", phone: "", notes: "", total: "", ...stay }))).error).toMatch(/just taken/);
  const [closure] = await db.select().from(bookings).where(eq(bookings.source, "closure"));
  expect((await desk.cancel({}, form({ id: closure.id }))).error).toMatch(/Rooms and prices/); // reception can't reopen it
  expect((await snapshot(db)).bookings).toBe(before.bookings);
  expect((await searchBookings(db, { q: "Painting" })).total).toBe(0);
  as("manager");
  expect((await desk.openRoom({}, form({ id: closure.id }))).done).toBeTruthy();
  expect((await freeRooms(db, stay)).some((r) => r.id === room.id)).toBe(true);
});

test("the change record says what changed, and a refused change leaves no line", async () => {
  as("manager");
  const [type] = await db.select().from(roomTypes).orderBy(roomTypes.sort);
  const values = { id: type.id, name: type.name, description: type.description, beds: type.beds, facilities: type.facilities.join("\n"), adults: 2, children: 1, sort: 1, active: "on" };
  await desk.saveType({}, form({ ...values, price: 3200 }));
  expect(await latest()).toMatchObject({ action: "Changed room type Sample Deluxe", detail: "price from ₹3,000 to ₹3,200" });
  const lines = (await db.select().from(auditLog)).length;
  await desk.saveType({}, form({ ...values, price: 3200 }));
  await desk.saveExtras({}, form({ bedding: 800 })); // the same as before
  expect((await desk.saveRoom({}, form({ id: room.id, number: "S2", typeId: type.id, active: "on" }))).error).toMatch(/already a room/);
  expect(await db.select().from(auditLog)).toHaveLength(lines);

  await desk.saveCoupon({}, form({ code: "winter", kind: "percent", value: 10, min: "", maxDiscount: "", expiresOn: "", usageLimit: "", perCustomerLimit: "", active: "on" }));
  const [coupon] = await db.select().from(coupons);
  await desk.deleteCoupon({}, form({ id: coupon.id }));
  expect((await latest()).action).toBe("Deleted coupon WINTER");
});

test("rooms, types, extras and photos can be managed, and nothing with a booking disappears", async () => {
  as("manager");
  expect((await desk.saveExtras({}, form({ bedding: 900 }))).done).toBeTruthy();
  expect(await latest()).toMatchObject({ detail: "extra bedding from ₹800 to ₹900" });
  await desk.saveExtras({}, form({ bedding: 800 }));

  expect((await desk.saveType({}, form({ name: "Lake View!", description: "", beds: "", facilities: "", price: 5000, adults: 2, children: 1, sort: 9, active: "on" }))).done).toBeTruthy();
  const [type] = await db.select().from(roomTypes).where(eq(roomTypes.slug, "lake-view"));
  await desk.saveRoom({}, form({ number: "L1", typeId: type.id, active: "on" }));
  const stay = { checkIn: day(90), checkOut: day(92) };
  const lake = async () => (await availability(db, stay)).find((t) => t.id === type.id);
  expect((await lake())!.left).toBe(1);

  const { default: sharp } = await import("sharp");
  const picture = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: "#a8471d" } }).jpeg().withExif({ IFD0: { Copyright: "secret place" } }).toBuffer();
  const upload = (data: Uint8Array, alt = "A room") => { const f = form({ id: type.id, alt }); f.set("photo", new File([new Uint8Array(data)], "a.jpg", { type: "image/jpeg" })); return desk.addPhoto({}, f); };
  expect((await upload(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"))).error).toMatch(/isn't a photo/);
  await upload(picture, "First");
  await upload(picture, "Second");
  let shown = (await lake())!.photos;
  expect(shown.map((p) => [p.alt, p.width, p.height])).toEqual([["First", 2000, 1000], ["Second", 2000, 1000]]);
  const served = await servePhoto(new Request("http://localhost"), { params: Promise.resolve({ id: shown[0].id }) });
  const bytes = Buffer.from(await served.arrayBuffer());
  expect([served.status, served.headers.get("Content-Type"), bytes.subarray(8, 12).toString(), bytes.includes("secret place")]).toEqual([200, "image/webp", "WEBP", false]);
  expect((await servePhoto(new Request("http://localhost"), { params: Promise.resolve({ id: "x" }) })).status).toBe(404);
  await desk.changePhoto({}, form({ id: shown[1].id, do: "first" }));
  shown = (await lake())!.photos;
  expect(shown.map((p) => p.alt)).toEqual(["Second", "First"]);
  await desk.changePhoto({}, form({ id: shown[0].id, do: "delete" }));
  expect((await lake())!.photos.map((p) => p.alt)).toEqual(["First"]);

  // A room with a guest coming can't go. One without can, and its past stays on record.
  const [room1] = await db.select().from(rooms).where(eq(rooms.number, "L1"));
  const booking = await createStaffBooking(db, { roomIds: [room1.id], ...stay, guests: 1, guestName: "Lake guest", bedding: true });
  expect((await lake())!.left).toBe(0);
  expect((await desk.removeType({}, form({ id: type.id }))).error).toMatch(/rooms/);
  expect((await desk.removeRoom({}, form({ id: room1.id }))).error).toMatch(/has a booking/);
  const line = (await findById(db, booking.id))!.rooms[0];
  expect((await desk.changeRoom({}, form({ id: line.id, roomId: room.id }))).done).toBe("Moved.");
  expect(await latest()).toMatchObject({ detail: "from L1 to S1", bookingId: booking.id });
  expect((await desk.removeRoom({}, form({ id: room1.id }))).done).toBeTruthy();
  expect((await desk.addBooking({}, form({ roomId: room1.id, guests: 1, guestName: "Nobody", phone: "", notes: "", total: "", ...stay }))).error).toMatch(/doesn't exist/);
  expect((await desk.removeType({}, form({ id: type.id }))).done).toBeTruthy();
  expect(await lake()).toBeUndefined();
  expect((await findById(db, booking.id))!.rooms[0]).toMatchObject({ number: "S1", name: "Lake View!", bedding: true });
  await cancelBooking(db, booking.id, 0);
});

test("staff can add the hall for one day of a stay, and its day only matters when the hall is ticked", async () => {
  as("reception");
  const [hall] = await db.select().from(rooms).where(eq(rooms.number, "S4"));
  const add = async (hallDay: string, ...ids: string[]) => {
    const f = form({ guests: 2, guestName: "Hall guest", phone: "", notes: "", total: 5000, checkIn: day(70), checkOut: day(73), hallDay });
    ids.forEach((id) => f.append("roomId", id));
    try { return (await desk.addBooking({}, f)).error; } catch (e) { return (e as Error).message; }
  };
  expect(await add(day(75), room.id, hall.id)).toMatch(/during the stay/);
  expect(await add(day(71), room.id, hall.id)).toMatch(/^to /);
  const [{ booking, rooms: lines }] = (await searchBookings(db, { q: "Hall guest" })).rows;
  expect(lines.map((l) => [l.number, l.checkIn, l.checkOut])).toEqual([["S1", day(70), day(73)], ["S4", day(71), day(72)]]);
  await cancelBooking(db, booking.id, 0);
  expect(await add(day(0), room.id)).toMatch(/^to /);
  await cancelBooking(db, (await searchBookings(db, { q: "Hall guest", status: "confirmed" })).rows[0].booking.id, 0);
});

test("tax rates and extra sales are for managers, and leave a line in the change record", async () => {
  as("manager");
  expect((await desk.saveTax({}, form({ room: 5, hall: 101 }))).error).toBeTruthy();
  expect((await desk.saveTax({}, form({ room: 5, hall: 12.5 }))).done).toBeTruthy();
  expect(await latest()).toMatchObject({ action: "Changed the tax rates", detail: "rooms from 0% to 5%; dining hall and food from 0% to 12.5%" });
  expect((await desk.addSale({}, form({ day: day(1), kind: "hall", amount: 500, note: "" }))).error).toMatch(/up to today/);
  expect((await desk.addSale({}, form({ day: day(0), kind: "hall", amount: 500, note: "Lunch" }))).done).toBeTruthy();
  const [sale] = await db.select().from(sales);
  expect((await salesByDay(db, day(0), day(0))).get(day(0))?.hallPaise).toBe(50000);
  expect((await desk.removeSale({}, form({ id: sale.id }))).done).toBeTruthy();
  expect((await latest()).action).toBe("Removed a sale");
  as("reception");
  await expect(desk.addSale({}, form({ day: day(0), kind: "room", amount: 1, note: "" }))).rejects.toThrow();
  await expect(desk.saveTax({}, form({ room: 1, hall: 1 }))).rejects.toThrow();
});

test("search and filters find the right bookings, and payment status matches the rest of the site", async () => {
  await createStaffBooking(db, { roomIds: [room.id], checkIn: day(50), checkOut: day(51), guests: 1, guestName: "100% O'Brien", phone: "0194 555 0101" });
  await createStaffBooking(db, { roomIds: [room.id], checkIn: day(52), checkOut: day(53), guests: 1, guestName: "Priced", totalPaise: 200000 });
  const { rows } = await searchBookings(db, {});
  for (const r of rows) expect(r.money, r.booking.reference).toBe(paymentStatus((await findById(db, r.booking.id))!));
  expect(new Set(rows.map((r) => r.money)).size).toBeGreaterThanOrEqual(4);

  const names = async (query: Record<string, string>) => (await searchBookings(db, readFilters(query))).rows.map((r) => r.booking.guestName);
  expect(await names({ q: "100%" })).toEqual(["100% O'Brien"]);
  expect(await names({ q: "%" })).toEqual(["100% O'Brien"]);
  expect(await names({ q: "'; drop table bookings; --" })).toEqual([]);
  expect(await names({ q: "01945550101" })).toEqual(["100% O'Brien"]);
  expect(await names({ q: "98765-43210", from: day(20), to: day(20) })).toEqual(["Web Guest"]);
  expect(await names({ q: "UPI-1", status: "cancelled" })).toEqual(["Web Guest"]);
  expect(await names({ money: "Not paid", status: "confirmed" })).toEqual(["Priced"]);
  expect(await names({ room: "S2" })).toEqual([]);
  expect(readFilters({ status: "constructor", money: "x", from: "2026-02-31", q: ["a", "b"] })).toEqual({});
});

test("part refunds: the right amount is sent, counted and shown everywhere", async () => {
  as("manager");
  const before = (await snapshot(db)).revenuePaise;
  const { booking, payment } = await paidOnline(26);
  await desk.takePayment({}, form({ id: booking.id, amount: 500, method: "cash" }));
  expect((await desk.cancel({}, form({ id: booking.id, share: 70 }))).error).toBeTruthy(); // not one of the hotel's shares
  as("reception");
  await expect(desk.cancel({}, form({ id: booking.id, share: 50 }))).rejects.toThrow(/to \/staff$/);
  as("manager");
  expect((await desk.cancel({}, form({ id: booking.id, share: 50 }))).done).toMatch(/hand back ₹250/);
  expect(browser.sent.at(-1)).toEqual([45000, `${payment.id}-first`]);
  const shown = async () => { const { rows } = await searchBookings(db, { q: booking.reference }); return [rows[0].money, rows[0].paidPaise]; };
  expect(await shown()).toEqual(["Refund being processed", 70000]);
  const desks = (await findById(db, booking.id))!.payments[1].id;
  await desk.refund({}, form({ id: desks, share: 100 })); // too late to change the amount
  const found = (await findById(db, booking.id))!;
  expect([paymentStatus(found), found.paidPaise]).toEqual(["Part refunded", 70000]);
  expect(await shown()).toEqual(["Part refunded", 70000]);
  expect((await snapshot(db)).revenuePaise).toBe(before + 70000);
});

test("money kept at cancelling can be refunded later, and a lost answer reuses its key", async () => {
  as("reception");
  const { booking, payment } = await paidOnline(28);
  await desk.cancel({}, form({ id: booking.id }));
  as("manager");
  expect((await desk.refund({}, form({ id: payment.id }))).error).toMatch(/how much/);
  browser.refuse = true;
  expect((await desk.refund({}, form({ id: payment.id, share: 30 }))).error).toMatch(/didn't go through/);
  browser.refuse = false;
  expect((await desk.refund({}, form({ id: payment.id }))).done).toBe("Refunded.");
  expect(browser.sent.slice(-2)).toEqual([[27000, `${payment.id}-first`], [27000, `${payment.id}-first`]]);
});

test("a hold that ran out shows as unpaid in time, not as waiting", async () => {
  const [b] = await db.insert(bookings).values({ token: "old", reference: "GUL-OLD", checkIn: day(60), checkOut: day(61), guests: 1, guestName: "Gone", plan: "full", subtotalPaise: 100, totalPaise: 100, status: "held", source: "web", holdExpiresAt: new Date(Date.now() - 1000) }).returning();
  expect((await searchBookings(db, { status: "expired" })).rows.map((r) => r.booking.id)).toEqual([b.id]);
  expect((await searchBookings(db, { status: "held" })).total).toBe(0);
});

test("dashboard rooms always add up, and money matches the payments", async () => {
  const all = await db.select().from(rooms).where(eq(rooms.removed, false)).orderBy(rooms.sort);
  await createStaffBooking(db, { roomIds: [all[0].id], checkIn: day(-1), checkOut: day(1), guests: 1, guestName: "Here" });
  await createStaffBooking(db, { roomIds: [all[1].id], checkIn: day(0), checkOut: day(2), guests: 1, guestName: "Arriving" });
  await db.update(rooms).set({ active: false }).where(eq(rooms.id, all[2].id));
  const s = await snapshot(db);
  expect([s.rooms, s.available, s.occupied, s.reserved, s.closed]).toEqual([3, 0, 1, 1, 1]);
  expect(s.arrivals.map((a) => a.booking.guestName)).toEqual(["Arriving"]);
  expect(s.departures.map((a) => a.booking.guestName)).toEqual(["Here", "Arriving"]);
  const kept = (await db.select().from(payments)).reduce((n, p) => n + keptOf(p), 0);
  expect(s.revenuePaise).toBe(kept);
  const owed = (await db.select().from(bookings).where(and(eq(bookings.status, "confirmed")))).map(async (b) => (b.totalPaise ? (await findById(db, b.id))!.balancePaise : 0));
  expect(s.owedPaise).toBe((await Promise.all(owed)).reduce((a, b) => a + b, 0));
  await db.update(rooms).set({ active: true }).where(eq(rooms.id, all[2].id));
});

test("charts split stays between months and use Srinagar's dates", async () => {
  const fresh = await openLocal();
  const [r] = await fresh.select().from(rooms).orderBy(rooms.sort);
  // 1 March 2027 in Srinagar, still 28 February in London.
  const now = new Date("2027-02-28T20:00:00Z");
  const base = { guests: 1, guestName: "x", subtotalPaise: 100000, totalPaise: 100000, source: "web" as const, createdAt: now };
  const made = await fresh.insert(bookings).values([
    { ...base, token: "a", reference: "a", checkIn: "2027-01-30", checkOut: "2027-02-03", plan: "full", status: "confirmed" },
    { ...base, token: "b", reference: "b", checkIn: "2027-03-10", checkOut: "2027-03-11", plan: "advance", status: "cancelled", cancelledAt: now },
    { ...base, token: "c", reference: "c", checkIn: "2027-03-20", checkOut: "2027-03-21", plan: "full", status: "expired" },
  ]).returning();
  await fresh.insert(bookedRooms).values(made.map((b) => ({ ...b, id: undefined, bookingId: b.id, roomId: r.id, typeId: r.typeId })));
  const [a] = made;
  await fresh.insert(payments).values([
    { bookingId: a.id, kind: "full", amountPaise: 100000, orderId: "a", status: "paid", paidAt: now },
    { bookingId: a.id, kind: "full", amountPaise: 100000, orderId: "b", status: "refunded", paidAt: now },
  ]);
  const { months, rooms: byRoom, openRooms } = await trends(fresh, 3, now);
  expect(openRooms).toBe(3);
  expect(months.map((m) => m.month)).toEqual(["2027-01", "2027-02", "2027-03"]);
  expect(months.map((m) => m.occupancy)).toEqual([2.2, 2.4, 0]); // 2 of 93 nights, 2 of 84
  expect(months[2]).toMatchObject({ bookings: 2, cancelled: 1, full: 1, advance: 1, revenuePaise: 100000 });
  expect(byRoom).toEqual([{ room: "S1", n: 2 }, { room: "S2", n: 0 }, { room: "S3", n: 0 }]);
});

test("the Excel file holds only matching bookings, and the download is recorded", async () => {
  as("manager");
  expect((await exportRows(db, { from: day(50), to: day(52) })).map((r) => r.booking.guestName)).toEqual(["Priced", "100% O'Brien"]);
  const file = await download(new Request(`http://localhost/staff/export?from=${day(50)}&to=${day(52)}`));
  expect([file.status, file.headers.get("Cache-Control")]).toEqual([200, "private, no-store"]);
  expect(Buffer.from(await file.arrayBuffer()).subarray(0, 2).toString()).toBe("PK");
  expect((await latest()).detail).toBe(`2 bookings, from ${day(50)}, to ${day(52)}`);
});
