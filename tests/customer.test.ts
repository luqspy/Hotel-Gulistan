import { beforeAll, expect, test, vi } from "vitest";
import { openLocal, type Db } from "@/db";
import { customers, rooms } from "@/db/schema";
import { createWebBooking } from "@/lib/bookings";
import { createCode, createSession, customerFor, opensBooking, redeemCode } from "@/lib/customer";

vi.mock("next/headers", () => ({}));

let db: Db;
const email = "guest@example.com";
const now = new Date("2027-01-01T06:00:00Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

beforeAll(async () => {
  db = await openLocal();
  await db.insert(customers).values({ email });
});

test("a code works once, only for its own address, and only for ten minutes", async () => {
  expect(await createCode(db, "stranger@example.com", now)).toBeNull();
  const code = (await createCode(db, email, now))!;
  expect(code).toMatch(/^\d{6}$/);
  expect(await redeemCode(db, "stranger@example.com", code, now)).toBeNull();
  expect(await redeemCode(db, email, code, later(11))).toBeNull();
  const tries = await Promise.all([redeemCode(db, email, code, now), redeemCode(db, email, code, now)]);
  expect(tries.filter(Boolean)).toHaveLength(1);
  expect(await redeemCode(db, email, code, now)).toBeNull();
});

test("five wrong guesses kill the code, and a new code replaces the old one", async () => {
  const first = (await createCode(db, email, now))!;
  await Promise.all(Array.from({ length: 5 }, () => redeemCode(db, email, wrong(first), now)));
  expect(await redeemCode(db, email, first, now)).toBeNull();
  const second = (await createCode(db, email, now))!;
  expect((await redeemCode(db, email, second, now))?.email).toBe(email);
});

test("sessions end, and a single-booking session opens nothing else", async () => {
  const [room] = await db.select().from(rooms).limit(1);
  const booking = await createWebBooking(db, { roomId: room.id, checkIn: "2027-03-10", checkOut: "2027-03-11", guests: 1, guestName: "Guest", email, plan: "full", expectedPaise: room.pricePaise }, now);
  const full = await createSession(db, booking.customerId!, null, now);
  expect((await customerFor(db, full, now))?.email).toBe(email);
  expect(await customerFor(db, full, later(8 * 24 * 60))).toBeNull();
  expect(await customerFor(db, "made-up", now)).toBeNull();

  const single = await createSession(db, booking.customerId!, booking.id, now);
  expect(await opensBooking(db, single, booking.id, now)).toBe(true);
  expect(await opensBooking(db, single, crypto.randomUUID(), now)).toBe(false);
  expect(await customerFor(db, single, now)).toBeNull();
});
