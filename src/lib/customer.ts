import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, lt, lte, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import type { Db } from "@/db";
import { customers, customerSessions, loginCodes, type Booking, type Customer } from "@/db/schema";

export const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const SESSION_DAYS = 7;
const COOKIE = "gulistan_guest";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const hashCode = (email: string, code: string) => hash(`${email}:${code}`);

/** A new six-digit code, or null when nobody has booked with this address. */
export async function createCode(db: Db, email: string, now = new Date()) {
  await db.delete(loginCodes).where(lte(loginCodes.expiresAt, now));
  const [customer] = await db.select().from(customers).where(eq(customers.email, email));
  if (!customer) return null;
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const fresh = { codeHash: hashCode(email, code), attempts: 0, expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000) };
  await db.insert(loginCodes).values({ email, ...fresh }).onConflictDoUpdate({ target: loginCodes.email, set: fresh });
  return code;
}

/** Works once. Each try is counted before the code is compared, so guesses sent together can't slip past the limit. */
export async function redeemCode(db: Db, email: string, code: string, now = new Date()): Promise<Customer | null> {
  const [row] = await db.update(loginCodes).set({ attempts: sql`${loginCodes.attempts} + 1` })
    .where(and(eq(loginCodes.email, email), gt(loginCodes.expiresAt, now), lt(loginCodes.attempts, MAX_ATTEMPTS))).returning();
  if (!row || !timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(hashCode(email, code)))) return null;
  const [used] = await db.delete(loginCodes).where(and(eq(loginCodes.email, email), eq(loginCodes.codeHash, row.codeHash))).returning();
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
