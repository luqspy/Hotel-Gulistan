import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { currentStaff, MIN_PASSWORD, needsSetup, setupReady } from "@/lib/staff";
import { login, setUp } from "../account-actions";

export const metadata: Metadata = { title: "Staff sign in", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function Login() {
  if (await currentStaff()) redirect("/staff");
  const setup = await needsSetup(await getDb());
  return (
    <main className="shell max-w-sm py-24">
      <h1 className="text-4xl">{setup ? "Set up the owner account" : "Staff sign in"}</h1>
      {!setup ? (
        <ActionForm action={login} submit="Sign in" className="mt-8 grid gap-4">
          <label className="font-semibold">Email<input className="field mt-1 font-normal" type="email" name="email" autoComplete="username" required /></label>
          <label className="font-semibold">Password<input className="field mt-1 font-normal" type="password" name="password" autoComplete="current-password" required /></label>
        </ActionForm>
      ) : setupReady() ? (
        <ActionForm action={setUp} submit="Create owner account" className="mt-8 grid gap-4">
          <p>This page works once. The owner can then add everyone else.</p>
          <label className="font-semibold">Setup password<span className="block text-base font-normal text-muted">STAFF_PASSWORD in your settings</span><input className="field mt-1 font-normal" type="password" name="setup" autoComplete="off" required /></label>
          <label className="font-semibold">Your name<input className="field mt-1 font-normal" name="name" autoComplete="name" maxLength={80} required /></label>
          <label className="font-semibold">Your email<input className="field mt-1 font-normal" type="email" name="email" autoComplete="username" required /></label>
          <label className="font-semibold">Choose a new password<span className="block text-base font-normal text-muted">{MIN_PASSWORD} characters or more</span><input className="field mt-1 font-normal" type="password" name="password" autoComplete="new-password" minLength={MIN_PASSWORD} required /></label>
        </ActionForm>
      ) : (
        <p className="mt-6">There are no staff accounts yet. Set STAFF_PASSWORD ({MIN_PASSWORD}+ characters) on the server, then reload this page.</p>
      )}
    </main>
  );
}
