"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Stay } from "@/components/stay-form";
import { HOLD_MINUTES } from "@/lib/hotel";

export function DetailsForm({ roomTypeId, stay }: { roomTypeId: string; stay: Stay }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, ...stay, roomTypeId }),
      });
      const result = await response.json();
      if (response.ok) return router.push(`/booking/${result.token}`);
      setError(result.error);
    } catch {
      setError("We couldn't reach the hotel's server. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mt-8 grid gap-5">
      <label className="font-semibold">Full name<input className="field mt-1 font-normal" name="guestName" autoComplete="name" required minLength={2} maxLength={100} /></label>
      <label className="font-semibold">Email<input className="field mt-1 font-normal" name="email" type="email" autoComplete="email" required maxLength={200} />
        <span className="mt-1 block font-normal text-muted">We send your confirmation here.</span></label>
      <label className="font-semibold">Phone<input className="field mt-1 font-normal" name="phone" type="tel" autoComplete="tel" required maxLength={25} /></label>
      <label className="font-semibold">Anything we should know? (optional)<textarea className="field mt-1 font-normal" name="notes" rows={3} maxLength={500} /></label>
      <p className="text-muted">
        By continuing you agree to the <Link className="link" href="/policies/terms">booking terms</Link> and{" "}
        <Link className="link" href="/policies/cancellation">cancellation policy</Link>. We hold the room for {HOLD_MINUTES} minutes while you pay.
      </p>
      {error && <p role="alert" className="font-semibold text-crimson">{error}</p>}
      <button className="btn justify-self-start" disabled={busy}>{busy ? "Holding your room…" : "Continue to payment"}</button>
    </form>
  );
}
