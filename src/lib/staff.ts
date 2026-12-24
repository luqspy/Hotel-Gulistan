import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const COOKIE = "gulistan_staff";
const HOURS = 12;

export const staffConfigured = () =>
  (process.env.STAFF_PASSWORD?.length ?? 0) >= 12 && (process.env.SESSION_SECRET?.length ?? 0) >= 32;

const same = (a: string, b: string) => {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
};

// The password is part of the key, so changing it signs everyone out.
const seal = (expires: string) =>
  createHmac("sha256", `${process.env.SESSION_SECRET}:${process.env.STAFF_PASSWORD}`).update(expires).digest("hex");

export async function signIn(password: string) {
  if (!staffConfigured() || !same(password, process.env.STAFF_PASSWORD!)) return false;
  const expires = String(Date.now() + HOURS * 3_600_000);
  (await cookies()).set(COOKIE, `${expires}.${seal(expires)}`, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: HOURS * 3600,
  });
  return true;
}

export const signOut = async () => void (await cookies()).delete(COOKIE);

/** Every staff page and action calls this first. */
export async function requireStaff() {
  const [expires, signature] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  const valid = staffConfigured() && expires && signature && same(seal(expires), signature) && Number(expires) > Date.now();
  if (!valid) redirect("/staff/login");
}
