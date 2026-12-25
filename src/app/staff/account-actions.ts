"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { staff } from "@/db/schema";
import { allow } from "@/lib/rate-limit";
import { createFirstOwner, endSessions, hashPassword, MIN_PASSWORD, passwordMatches, record, requireStaff, setupPasswordMatches, signIn, signOut } from "@/lib/staff";
import type { FormState } from "./actions";

const TOO_MANY = "Too many attempts. Wait 15 minutes and try again.";

const Password = z.string().min(MIN_PASSWORD, `Use a password of ${MIN_PASSWORD} characters or more.`).max(200);
const Person = z.object({
  name: z.string().trim().min(2, "Enter a name.").max(80),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a valid email address.")),
});
const Role = z.enum(["reception", "manager", "owner"], "Choose a role.");

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const db = await getDb();
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200).trim(); // Trimmed again, or spaces before the cut would start a new count.
  const password = String(form.get("password") ?? "").slice(0, 200);
  // Counted by address first. Tries refused there don't count against the account, and the account's own limit is
  // higher, so one computer can't lock somebody else out. It still stops guessing from many computers.
  if (!(await allow(db, "staff-login", 10, 15)) || !(await allow(db, "staff-login-as", 60, 15, email))) return { error: TOO_MANY };
  if (!(await signIn(db, email, password))) return { error: "That email and password don't match a staff account." };
  redirect("/staff");
}

/** Works only while there are no staff accounts at all. */
export async function setUp(_: FormState, form: FormData): Promise<FormState> {
  const db = await getDb();
  if (!(await allow(db, "staff-setup", 10, 15))) return { error: TOO_MANY };
  if (!setupPasswordMatches(String(form.get("setup") ?? ""))) return { error: "The setup password isn't right. It is STAFF_PASSWORD in your settings." };
  const parsed = Person.extend({ password: Password }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!(await createFirstOwner(db, parsed.data))) return { error: "There is already an owner. Reload the page to sign in." };
  redirect("/staff");
}

export async function logout() {
  await signOut(await getDb());
  redirect("/staff/login");
}

export async function changePassword(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const db = await getDb();
  if (!(await allow(db, "staff-password", 10, 15, me.id))) return { error: TOO_MANY };
  if (!(await passwordMatches(String(form.get("current") ?? ""), me.passwordHash))) return { error: "Your current password isn't right." };
  const next = Password.safeParse(form.get("password"));
  if (!next.success) return { error: next.error.issues[0].message };
  const passwordHash = await hashPassword(next.data);
  const changed = await db.transaction(async (tx) => {
    // Only if the password just checked is still the one on file: an owner may have reset it meanwhile.
    const [row] = await tx.update(staff).set({ passwordHash }).where(and(eq(staff.id, me.id), eq(staff.active, true), eq(staff.passwordHash, me.passwordHash))).returning();
    if (!row) return false;
    await endSessions(tx, me.id, true);
    await record(tx, me, "Changed their own password");
    return true;
  });
  if (!changed) return { error: "Your account was changed a moment ago. Sign in again." };
  return { done: "Password changed. Any other devices are signed out." };
}

const isDuplicate = (error: unknown) => (error as { cause?: { code?: string } })?.cause?.code === "23505";

export async function addStaff(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff("owner");
  const parsed = Person.extend({ password: Password, role: Role }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { password, ...person } = parsed.data;
  const passwordHash = await hashPassword(password);
  try {
    await (await getDb()).transaction(async (tx) => {
      await tx.insert(staff).values({ ...person, passwordHash });
      await record(tx, me, "Added a staff account", `${person.name}, ${person.email}, ${person.role}`);
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: "Someone already uses that email." };
    throw error;
  }
  revalidatePath("/staff/team");
  return { done: `${person.name} can sign in now. Tell them the password in person, and ask them to change it.` };
}

export async function updateStaff(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff("owner");
  const id = z.uuid().safeParse(form.get("id"));
  const role = Role.safeParse(form.get("role"));
  const active = form.get("active") === "on";
  const given = String(form.get("password") ?? "");
  const password = given ? Password.safeParse(given) : undefined;
  if (!id.success || !role.success) return { error: "Choose a role." };
  if (password && !password.success) return { error: password.error.issues[0].message };
  const passwordHash = password ? await hashPassword(password.data!) : undefined;
  const problem = await (await getDb()).transaction(async (tx) => {
    // Owners are locked together, so two of them can't remove each other at the same moment.
    const owners = await tx.select().from(staff).where(eq(staff.role, "owner")).orderBy(staff.id).for("update");
    const [person] = await tx.select().from(staff).where(eq(staff.id, id.data)).for("update");
    if (!person) return "That account couldn't be found.";
    if (person.id === me.id) return "Ask another owner to change your own account. Your password is under your name at the top.";
    if (!owners.some((o) => o.id === me.id && o.active)) return "Your own account has changed. Reload the page.";
    await tx.update(staff).set({ role: role.data, active, ...(passwordHash ? { passwordHash } : {}) }).where(and(eq(staff.id, person.id), ne(staff.id, me.id)));
    if (!active || passwordHash) await endSessions(tx, person.id);
    const detail = [
      person.role !== role.data ? `role from ${person.role} to ${role.data}` : "",
      person.active !== active ? (active ? "switched on" : "switched off") : "",
      passwordHash ? "new password set" : "",
    ].filter(Boolean).join("; ");
    if (detail) await record(tx, me, `Changed ${person.name}'s account`, detail);
    return null;
  });
  if (problem) return { error: problem };
  revalidatePath("/staff/team");
  return { done: "Saved." };
}
