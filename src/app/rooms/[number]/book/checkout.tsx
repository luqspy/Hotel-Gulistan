"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { RobotCheck } from "@/components/robot-check";
import { StaySummary } from "@/components/stay-summary";
import { rupees } from "@/lib/format";
import { HOLD_MINUTES, hotel } from "@/lib/hotel";
import { ADVANCE_PERCENT, dueNow, type Plan, type Price } from "@/lib/pricing";
import type { Stay } from "@/lib/stay-params";

type Props = { room: { id: string; title: string }; stay: Stay; startPlan: Plan; startPrice: Price; payable: boolean; siteKey?: string };

const OFFLINE = "We couldn't reach the hotel's server. Check your connection and try again.";

async function send(url: string, body: object) {
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    return response.ok ? { result } : { error: (result.error as string) ?? OFFLINE };
  } catch {
    return { error: OFFLINE };
  }
}

export function Checkout({ room, stay, startPlan, startPrice, payable, siteKey }: Props) {
  const router = useRouter();
  const [plan, setPlan] = useState(startPlan);
  const [price, setPrice] = useState(startPrice);
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState("");
  const [couponNote, setCouponNote] = useState("");
  const [busy, setBusy] = useState<"" | "coupon" | "booking">("");
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [round, setRound] = useState(0);

  const now = dueNow(price.totalPaise, plan);
  const later = price.totalPaise - now;

  async function applyCoupon() {
    setBusy("coupon");
    const { result, error } = await send("/api/quote", { roomId: room.id, checkIn: stay.checkIn, checkOut: stay.checkOut, couponCode: code });
    setBusy("");
    setPrice(result ?? startPrice);
    setApplied(result ? code.trim().toUpperCase() : "");
    setCouponNote(result ? "" : error!);
  }

  function removeCoupon() {
    setPrice(startPrice);
    setApplied("");
    setCode("");
    setCouponNote("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    if (code.trim() && !applied) return setError("Apply your coupon code or clear it before you continue.");
    if (siteKey && !answer) return setError("Wait for the security check to finish, then press the button again.");
    setBusy("booking");
    setError("");
    const { result, error } = await send("/api/bookings", { ...form, ...stay, roomId: room.id, plan, couponCode: applied || undefined, robotAnswer: answer || undefined, expectedPaise: price.totalPaise });
    if (result) return router.push(`/booking/${result.token}`);
    setError(error!);
    setBusy("");
    // Each answer works once, so the next try needs a new check.
    setAnswer("");
    setRound(round + 1);
  }

  const plans: [Plan, string, string][] = [
    ["full", "Book now", `Pay ${rupees(price.totalPaise)} today. Nothing more to pay for the room.`],
    ["advance", "Reserve now", `Pay ${rupees(dueNow(price.totalPaise, "advance"))} today (${ADVANCE_PERCENT}%). Pay the other ${rupees(price.totalPaise - dueNow(price.totalPaise, "advance"))} later, online or in cash when you arrive.`],
  ];

  return (
    <form onSubmit={submit} className="mt-8 grid gap-12 md:grid-cols-[1.3fr_1fr] md:gap-16">
      <div className="grid content-start gap-5">
        <label className="font-semibold">Full name<input className="field mt-1 font-normal" name="guestName" autoComplete="name" required minLength={2} maxLength={100} /></label>
        <label className="font-semibold">Email<input className="field mt-1 font-normal" name="email" type="email" autoComplete="email" required maxLength={200} />
          <span className="mt-1 block font-normal text-muted">We send your confirmation here.</span></label>
        <label className="font-semibold">Phone<input className="field mt-1 font-normal" name="phone" type="tel" autoComplete="tel" required maxLength={25} /></label>
        <label className="font-semibold">Anything we should know? (optional)<textarea className="field mt-1 font-normal" name="notes" rows={3} maxLength={500} /></label>
        <fieldset className="mt-3 grid gap-3">
          <legend className="mb-3 font-display text-2xl font-semibold">How would you like to pay?</legend>
          {plans.map(([value, label, text]) => (
            <label key={value} className="flex cursor-pointer gap-4 rounded-sm border-2 border-line p-4 has-checked:border-ink has-checked:bg-sand">
              <input type="radio" name="plan" value={value} checked={plan === value} onChange={() => setPlan(value)} className="mt-1 size-5 shrink-0" />
              <span><strong>{label}</strong><span className="block">{text}</span></span>
            </label>
          ))}
        </fieldset>
      </div>
      <aside className="self-start bg-sand p-6">
        <StaySummary title={room.title} {...stay} price={price} couponCode={applied}
          after={[["To pay today", rupees(now)], ...(later ? [["To pay later", rupees(later)] as [string, string]] : [])]} />
        <div className="mt-5">
          {applied ? (
            <p role="status">Coupon <strong>{applied}</strong> applied. <button type="button" className="link" onClick={removeCoupon}>Remove</button></p>
          ) : (
            <>
              <label htmlFor="coupon" className="font-semibold">Coupon code (optional)</label>
              <div className="mt-1 flex gap-3">
                <input id="coupon" className="field uppercase" value={code} maxLength={30} autoComplete="off" autoCapitalize="characters" onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (code.trim()) void applyCoupon(); } }} aria-describedby="coupon-note" />
                <button type="button" className="btn-plain" disabled={!code.trim() || busy !== ""} onClick={applyCoupon}>{busy === "coupon" ? "Checking…" : "Apply"}</button>
              </div>
              <p id="coupon-note" role="status" className="mt-2 font-semibold text-danger">{couponNote}</p>
            </>
          )}
        </div>
        <p className="mt-5 text-muted">
          By continuing you agree to the <Link className="link" href="/policies/terms">terms</Link>,{" "}
          <Link className="link" href="/policies/booking">booking policy</Link> and{" "}
          <Link className="link" href="/policies/cancellation">cancellation policy</Link>. The{" "}
          <Link className="link" href="/policies/privacy">privacy policy</Link> says how we use your details. We hold the room for {HOLD_MINUTES} minutes while you pay.
        </p>
        {payable && siteKey && <RobotCheck key={round} siteKey={siteKey} onAnswer={setAnswer} />}
        {error && <p role="alert" className="mt-4 font-semibold text-danger">{error}</p>}
        {payable ? <button className="btn mt-5 w-full" disabled={busy !== ""}>{busy === "booking" ? "Holding your room…" : "Continue to payment"}</button>
          : <p className="mt-5 font-semibold">Online payment isn&apos;t available right now. Please call <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a> to book.</p>}
      </aside>
    </form>
  );
}
