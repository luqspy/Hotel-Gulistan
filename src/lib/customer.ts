import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import type { Db } from "@/db";
import { bookings, customers, customerSessions, loginCodes, payments, type Booking, type Customer } from "@/db/schema";

export const CODE_MINUTES = 10;
export const CODE_LENGTH = 8;
const MAX_ATTEMPTS = 5;
const SESSION_DAYS = 7;
const COOKIE = "gulistan_guest";
const CODE_COOKIE = "gulistan_code";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const hashCode = (key: string, code: string) => hash(`${key}:${code}`);
/** A code belongs to one address and one browser, so a stranger can't replace or use up somebody else's. */
const codeKey = (email: string, browser: string) => hash(`${email}:${browser}`);

/**
 * A new eight-digit code, or null when nobody has really booked with this address. Unpaid holds don't count:
 * anyone can type any address there, and the hotel would be sending codes to strangers.
 */
export async function createCode(db: Db, email: string, browser: string, now = new Date()) {
  await db.delete(loginCodes).where(lte(loginCodes.expiresAt, now));
  const [booked] = await db.select({ id: bookings.id }).from(customers).innerJoin(bookings, eq(bookings.customerId, customers.id))
    .leftJoin(payments, eq(payments.bookingId, bookings.id))
    .where(and(eq(customers.email, email), or(inArray(bookings.status, ["confirmed", "cancelled"]), ne(payments.status, "created")))).limit(1);
  if (!booked) return null;
  const key = codeKey(email, browser);
  const code = String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
  const fresh = { codeHash: hashCode(key, code), attempts: 0, expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000) };
  await db.insert(loginCodes).values({ key, ...fresh }).onConflictDoUpdate({ target: loginCodes.key, set: fresh });
  return code;
}

/** Works once. Each try is counted before the code is compared, so guesses sent together can't slip past the limit. */
export async function redeemCode(db: Db, email: string, browser: string, code: string, now = new Date()): Promise<Customer | null> {
  const key = codeKey(email, browser);
  const [row] = await db.update(loginCodes).set({ attempts: sql`${loginCodes.attempts} + 1` })
    .where(and(eq(loginCodes.key, key), gt(loginCodes.expiresAt, now), lt(loginCodes.attempts, MAX_ATTEMPTS))).returning();
  if (!row || !timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(hashCode(key, code)))) return null;
  const [used] = await db.delete(loginCodes).where(and(eq(loginCodes.key, key), eq(loginCodes.codeHash, row.codeHash))).returning();
  if (!used) return null;
  const [customer] = await db.select().from(customers).where(eq(customers.email, email));
  return customer ?? null;
}

/** Returns the secret for the cookie. With a bookingId it opens that booking and nothing else. */
export async function createSession(db: Db, customerId: string, bookingId: string | null = null, now = new Date()) {
  await db.delete(customerSessions).where(lte(customerSessions.expiresAt, now));
  const secret = randomBytes(32).toString("base64url");
  await db.insert(customerSessions).values({ tokenHash: hash(secret), customerId, bookingId, expiresAt: new Date(now.getTime() + SESSION_DAYS * 86_400_000) });
  return secret;
}

export async function customerFor(db: Db, secret: string | undefined, now = new Date()): Promise<Customer | null> {
  if (!secret) return null;
  const [row] = await db.select({ customer: customers }).from(customerSessions).innerJoin(customers, eq(customerSessions.customerId, customers.id))
    .where(and(eq(customerSessions.tokenHash, hash(secret)), isNull(customerSessions.bookingId), gt(customerSessions.expiresAt, now)));
  return row?.customer ?? null;
}

export async function opensBooking(db: Db, secret: string | undefined, bookingId: string, now = new Date()) {
  if (!secret) return false;
  const [row] = await db.select({ id: customerSessions.bookingId }).from(customerSessions)
    .where(and(eq(customerSessions.tokenHash, hash(secret)), eq(customerSessions.bookingId, bookingId), gt(customerSessions.expiresAt, now)));
  return Boolean(row);
}

const options = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_DAYS * 86_400 } as const;
const bookingCookie = (id: string) => `${COOKIE}_${id.slice(0, 8)}`;

export async function signInCustomer(db: Db, customer: Customer) {
  (await cookies()).set(COOKIE, await createSession(db, customer.id), options);
}

/** Lets the browser that made a booking pay for it and see it without a code. */
export async function rememberBooking(db: Db, booking: Booking) {
  (await cookies()).set(bookingCookie(booking.id), await createSession(db, booking.customerId!, booking.id), options);
}

/** Marks the browser that asks for a code. Only it can use the code. */
export async function codeBrowser() {
  const jar = await cookies();
  const known = jar.get(CODE_COOKIE)?.value;
  if (known) return known;
  const browser = randomBytes(32).toString("base64url");
  jar.set(CODE_COOKIE, browser, { ...options, maxAge: 3600 });
  return browser;
}

/** The bookings made in this browser. */
export async function browserBookings(db: Db, now = new Date()) {
  const secrets = (await cookies()).getAll().filter((c) => c.name.startsWith(`${COOKIE}_`)).slice(0, 50).map((c) => hash(c.value));
  if (!secrets.length) return [];
  const rows = await db.select({ id: customerSessions.bookingId }).from(customerSessions).where(and(inArray(customerSessions.tokenHash, secrets), gt(customerSessions.expiresAt, now)));
  return rows.flatMap((r) => r.id ?? []);
}

export async function signOutCustomer(db: Db) {
  const jar = await cookies();
  // On a shared computer, signing out should close single bookings too.
  for (const { name, value } of jar.getAll()) {
    if (name !== COOKIE && !name.startsWith(`${COOKIE}_`)) continue;
    await db.delete(customerSessions).where(eq(customerSessions.tokenHash, hash(value)));
    jar.delete(name);
  }
}

export const currentCustomer = async (db: Db) => customerFor(db, (await cookies()).get(COOKIE)?.value);

/** Knowing a booking's address isn't enough: it must be this guest's booking, or made in this browser. */
export async function canOpen(db: Db, booking: Booking) {
  const customer = await currentCustomer(db);
  if (customer && customer.id === booking.customerId) return true;
  return opensBooking(db, (await cookies()).get(bookingCookie(booking.id))?.value, booking.id);
}
