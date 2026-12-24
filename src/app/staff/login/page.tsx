import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { staffConfigured } from "@/lib/staff";
import { login } from "../actions";

export const metadata: Metadata = { title: "Staff sign in", robots: { index: false } };
export const dynamic = "force-dynamic";

export default function Login() {
  return (
    <main className="shell max-w-sm py-24">
      <h1 className="text-4xl">Staff sign in</h1>
      {staffConfigured() ? (
        <ActionForm action={login} submit="Sign in" className="mt-8 grid gap-4">
          <label className="font-semibold">Password<input className="field mt-1" type="password" name="password" autoComplete="current-password" required /></label>
        </ActionForm>
      ) : (
        <p className="mt-6">Set STAFF_PASSWORD (12+ characters) and SESSION_SECRET (32+ characters) on the server first.</p>
      )}
    </main>
  );
}
