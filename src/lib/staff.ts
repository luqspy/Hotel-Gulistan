import { argon2, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, lte, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, type Db } from "@/db";
import { auditLog, staff, staffSessions, type Staff } from "@/db/schema";

const COOKIE = "gulistan_staff";
const HOURS = 12;
export const MIN_PASSWORD = 12;

export type Role = Staff["role"];
/**
 * reception: bookings, desk payments, cancelling without a refund.
 * manager: also refunds, rooms, prices, coupons, charts and Excel.
 * owner: also staff accounts and the change record.
 */
const rank: Record<Role, number> = { reception: 0, manager: 1, owner: 2 };
export const can = (person: Pick<Staff, "role">, role: Role) => rank[person.role] >= rank[role];

type Tx = Pick<Db, "select" | "insert" | "update" | "delete">;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

// Argon2id with OWASP's recommended settings. They are stored with each hash, so they can be raised later.
const COST = { memory: 19456, passes: 2, parallelism: 1 };

const derive = (password: string, nonce: Buffer, cost: typeof COST) =>
  new Promise<Buffer>((resolve, reject) =>
    argon2("argon2id", { message: password.normalize("NFKC"), nonce, tagLength: 32, ...cost }, (error, key) => (error ? reject(error) : resolve(key))));

export async function hashPassword(password: string) {
  const nonce = randomBytes(16);
  const key = await derive(password, nonce, COST);
  return ["argon2id", COST.memory, COST.passes, COST.parallelism, nonce.toString("base64"), key.toString("base64")].join("$");
}

export async function passwordMatches(password: string, stored: string) {
  const [, memory, passes, parallelism, nonce, key] = stored.split("$");
  const expected = Buffer.from(key, "base64");
  const actual = await derive(password, Buffer.from(nonce, "base64"), { memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism) });
  return timingSafeEqual(actual, expected);
}

/** Adds a line to the change record. Pass the transaction that makes the change, so neither happens alone. */
export async function record(tx: Pick<Db, "insert">, person: Pick<Staff, "id" | "name">, action: string, detail = "", bookingId?: string) {
  await tx.insert(auditLog).values({ staffId: person.id, staffName: person.name, action, detail, bookingId });
}

async function openSession(db: Tx, person: Staff, now: Date) {
  const token = randomBytes(32).toString("base64url");
  await db.delete(staffSessions).where(lte(staffSessions.expiresAt, now));
  await db.insert(staffSessions).values({ tokenHash: sha256(token), staffId: person.id, expiresAt: new Date(now.getTime() + HOURS * 3_600_000) });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: HOURS * 3600,
  });
}

let decoy: Promise<string> | undefined;

export async function signIn(db: Db, email: string, password: string, now = new Date()) {
  const [person] = await db.select().from(staff).where(eq(staff.email, email.trim().toLowerCase()));
  // Someone unknown costs the same time as a wrong password, so the wait doesn't say who works here.
  const matches = await passwordMatches(password, person?.passwordHash ?? (await (decoy ??= hashPassword(randomBytes(16).toString("hex")))));
  if (!person?.active || !matches) return null;
  return db.transaction(async (tx) => {
    // Checking takes a moment. If the password was reset or the account switched off meanwhile, the old one must not open a session.
    const [current] = await tx.select().from(staff).where(eq(staff.id, person.id)).for("update");
    if (!current?.active || current.passwordHash !== person.passwordHash) return null;
    await openSession(tx, current, now);
    await record(tx, current, "Signed in");
    return current;
  });
}

export async function signOut(db: Db) {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(staffSessions).where(eq(staffSessions.tokenHash, sha256(token)));
  jar.delete(COOKIE);
}

/** Read from the database every time, so switching someone off or changing their role works at once. */
export async function currentStaff(now = new Date()) {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await (await getDb()).select({ person: staff }).from(staffSessions).innerJoin(staff, eq(staffSessions.staffId, staff.id))
    .where(and(eq(staffSessions.tokenHash, sha256(token)), gt(staffSessions.expiresAt, now), eq(staff.active, true)));
  return row?.person ?? null;
}

/** Every staff page and action calls this first. */
export async function requireStaff(role: Role = "reception") {
  const person = await currentStaff();
  if (!person) redirect("/staff/login");
  if (!can(person, role)) redirect("/staff");
  return person;
}

/** STAFF_PASSWORD only opens the page that makes the first owner. After that it does nothing. */
export const setupReady = () => (process.env.STAFF_PASSWORD?.length ?? 0) >= MIN_PASSWORD;
export const setupPasswordMatches = (given: string) =>
  setupReady() && timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(process.env.STAFF_PASSWORD!)));

export const needsSetup = async (db: Tx) => (await db.select({ n: count() }).from(staff))[0].n === 0;

export type NewStaff = { name: string; email: string; password: string; role: Role };

export async function createFirstOwner(db: Db, input: Omit<NewStaff, "role">, now = new Date()) {
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    // Two people setting up at the same moment: the second waits here, then finds an owner.
    await tx.execute("lock table staff in exclusive mode");
    if (!(await needsSetup(tx))) return null;
    const [person] = await tx.insert(staff).values({ name: input.name, email: input.email, passwordHash, role: "owner" }).returning();
    await record(tx, person, "Set up the first owner account", person.email);
    await openSession(tx, person, now);
    return person;
  });
}

/** Signs a person out everywhere, except in the session making this request if asked. */
export async function endSessions(tx: Tx, staffId: string, keepThisOne = false) {
  const token = keepThisOne ? (await cookies()).get(COOKIE)?.value : undefined;
  await tx.delete(staffSessions).where(and(eq(staffSessions.staffId, staffId), token ? ne(staffSessions.tokenHash, sha256(token)) : undefined));
}
