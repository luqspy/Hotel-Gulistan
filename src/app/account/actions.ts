"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { CODE_LENGTH, CODE_MINUTES, codeBrowser, createCode, redeemCode, signInCustomer, signOutCustomer } from "@/lib/customer";
import { sendLoginCode } from "@/lib/email";
import { allow, visitor } from "@/lib/rate-limit";

export type SignInState = { error?: string; sentTo?: string };

const Email = z.email("Enter a valid email address.").max(200).transform((v) => v.toLowerCase());
const TOO_MANY = "Too many tries. Please wait 15 minutes.";

/** Says the same thing whether or not the address has bookings, so nobody can use it to find out who has stayed. */
export async function sendCode(_: SignInState, form: FormData): Promise<SignInState> {
  const email = Email.safeParse(String(form.get("email") ?? "").trim());
  if (!email.success) return { error: email.error.issues[0].message };
  const db = await getDb();
  const browser = await codeBrowser();
  const pair = `${email.data} ${await visitor()}`;
  // Counted for this visitor first, so one stranger can't use up the guest's own allowance. The last limit protects an
  // inbox from many strangers at once. When a limit is reached the code form stays, so a code already sent still works.
  if (!(await allow(db, "code", 10, 15)) || !(await allow(db, "code-to", 3, 15, pair))) return { error: TOO_MANY, sentTo: email.data };
  if (!(await allow(db, "code-day", 6, 1440, pair)) || !(await allow(db, "code-inbox", 30, 1440, email.data)))
    return { error: "Too many codes were asked for today. Use the last one we sent, or call reception.", sentTo: email.data };
  after(async () => {
    try {
      const code = await createCode(db, email.data, browser);
      if (code) await sendLoginCode(email.data, code, CODE_MINUTES);
    } catch (error) {
      console.error("Could not send a sign-in code", error);
    }
  });
  return { sentTo: email.data };
}

export async function enterCode(state: SignInState, form: FormData): Promise<SignInState> {
  const email = Email.safeParse(form.get("email"));
  const code = String(form.get("code") ?? "").replace(/\s/g, "");
  if (!email.success) return { error: "Start again with your email address." };
  const db = await getDb();
  if (!(await allow(db, "code-try", 20, 15))) return { error: TOO_MANY };
  const customer = new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code) ? await redeemCode(db, email.data, await codeBrowser(), code) : null;
  if (!customer) return { error: "That code isn't right or has run out. Check it, or ask for a new one." };
  await signInCustomer(db, customer);
  const next = String(form.get("next") ?? "");
  redirect(/^\/booking\/[\w-]+$/.test(next) ? next : "/account"); // Never to another site.
}

export async function signOut() {
  await signOutCustomer(await getDb());
  redirect("/account/login");
}
