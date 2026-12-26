"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { saveCart, useCart } from "@/components/cart";
import { RobotCheck } from "@/components/robot-check";
import { StayDates } from "@/components/stay-form";
import { StaySummary } from "@/components/stay-summary";
import { isHall, type CartRoom } from "@/lib/cart";
import type { TypeOnSale } from "@/lib/catalogue";
import { formatDate, stayProblem } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { CHILD_UNDER, HOLD_MINUTES, hotel, MAX_ROOMS } from "@/lib/hotel";
import { ADVANCE_PERCENT, couponProblem, dueNow, lineTotal, nightly, peopleProblem, priceStay, type Plan, type Terms } from "@/lib/pricing";
import { placesIn, roomDetails, sleeps } from "@/lib/rooms";
import { stayQuery } from "@/lib/stay-params";

type Extras = { beddingPaise: number };
type Props = { today: string; first: string; types: TypeOnSale[]; extras: Extras; payable: boolean; siteKey?: string };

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

const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** The people and extras for one room in the cart. */
function RoomChoices({ room, type, number, extras, problem, onChange, onRemove }: { room: CartRoom; type: TypeOnSale; number: number; extras: Extras; problem: string | null; onChange: (room: CartRoom) => void; onRemove: () => void }) {
  const extra = room.bedding ? 1 : 0;
  // A child can take an adult's place, but not the other way round.
  const mostAdults = type.adults + extra;
  const mostChildren = type.adults + type.children + extra - room.adults;
  const set = (change: Partial<CartRoom>) => {
    const next = { ...room, ...change };
    const beds = next.bedding ? 1 : 0;
    next.adults = Math.min(next.adults, type.adults + beds);
    next.children = Math.min(next.children, type.adults + type.children + beds - next.adults);
    onChange(next);
  };
  const choice = "flex cursor-pointer gap-3 py-1";
  return (
    <li className="grid gap-x-6 gap-y-4 py-7 sm:grid-cols-[9rem_1fr]">
      <Picture type={type} />
      <fieldset className="min-w-0">
        <legend className="float-left font-display text-2xl font-semibold"><span className="sr-only">Room {number}: </span>{type.name}</legend>
        <button type="button" className="link float-right" onClick={onRemove}>Remove<span className="sr-only"> {type.name}, room {number}</span></button>
        <div className="clear-both">
          <p className="text-muted">{rupees(type.pricePaise)} a night. {sleeps(type)}.</p>
          <div className="mt-4 grid max-w-sm grid-cols-2 gap-4">
            <label className="font-semibold">Adults
              <select className="field mt-1 font-normal" value={room.adults} onChange={(e) => set({ adults: Number(e.target.value) })}>{upTo(1, mostAdults).map((n) => <option key={n}>{n}</option>)}</select>
            </label>
            <label className="font-semibold">Children under {CHILD_UNDER}
              <select className="field mt-1 font-normal" value={room.children} onChange={(e) => set({ children: Number(e.target.value) })}>{upTo(0, mostChildren).map((n) => <option key={n}>{n}</option>)}</select>
            </label>
          </div>
          {type.bedding && <div className="mt-4"><label className={choice}><input type="checkbox" className="mt-1 size-5 shrink-0" checked={room.bedding} onChange={(e) => set({ bedding: e.target.checked })} /><span><strong>Extra bedding</strong> for one more person, {rupees(extras.beddingPaise)} a night</span></label></div>}
          {problem && <p role="alert" className="mt-2 font-semibold text-danger">{problem}</p>}
        </div>
      </fieldset>
    </li>
  );
}

/** The day a hall is for. Only its free days are offered. */
function HallChoice({ room, type, problem, onChange, onRemove }: { room: CartRoom; type: TypeOnSale; problem: string | null; onChange: (room: CartRoom) => void; onRemove: () => void }) {
  const fits = type.freeDays.includes(room.day!);
  return (
    <li className="grid gap-x-6 gap-y-4 py-7 sm:grid-cols-[9rem_1fr]">
      <Picture type={type} />
      <div className="min-w-0">
        <button type="button" className="link float-right" onClick={onRemove}>Remove<span className="sr-only"> {type.name}</span></button>
        <h3 className="font-display text-2xl">{type.name}</h3>
        <p className="text-muted">{rupees(type.pricePaise)} for the whole hall, for one day.</p>
        {type.freeDays.length > 0 && (
          <label className="mt-4 block max-w-sm font-semibold">Which day?
            <select className="field mt-1 font-normal" value={fits ? room.day : ""} onChange={(e) => onChange({ ...room, day: e.target.value })}>
              {!fits && <option value="" disabled>Choose a day</option>}
              {type.freeDays.map((day) => <option key={day} value={day}>{formatDate(day)}</option>)}
            </select>
          </label>
        )}
        {problem && <p role="alert" className="mt-2 font-semibold text-danger">{problem}</p>}
      </div>
    </li>
  );
}

function Picture({ type }: { type: TypeOnSale }) {
  const [photo] = type.photos;
  return photo ? <Image src={`/photos/${photo.id}`} alt="" width={photo.width} height={photo.height} sizes="9rem" className="hidden aspect-[4/3] w-36 rounded-lg object-cover sm:block" /> : <div className="hidden aspect-[4/3] w-36 rounded-lg bg-sand sm:block" />;
}

export function Checkout({ today, first, types, extras, payable, siteKey }: Props) {
  const router = useRouter();
  const cart = useCart(first);
  const [checking, check] = useTransition();
  const [plan, setPlan] = useState<Plan>("full");
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState<{ code: string; terms: Terms } | null>(null);
  const [couponNote, setCouponNote] = useState("");
  const [busy, setBusy] = useState<"" | "coupon" | "booking">("");
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [round, setRound] = useState(0);
  const [leaving, setLeaving] = useState(false);

  // The page may have been drawn a while ago, or for another tab's dates.
  const dates = cart ? stayQuery(cart) : "";
  useEffect(() => { check(() => router.refresh()); }, [dates, router]);

  if (leaving) return <p role="status" className="mt-8 text-lg">Taking you to payment…</p>;
  if (!cart) return <><p className="mt-5 text-lg">Your cart is empty.</p><div className="mt-6"><Link className="btn" href="/rooms">See our rooms</Link></div></>;

  const stay = { checkIn: cart.checkIn, checkOut: cart.checkOut };
  const dateProblem = stayProblem(stay.checkIn, stay.checkOut);
  const seen = new Map<string, number>();
  const lines = cart.rooms.map((room) => {
    const type = types.find((t) => t.slug === room.slug);
    const nth = (seen.get(room.slug) ?? 0) + 1;
    seen.set(room.slug, nth);
    if (!type) return { room, type, problem: "This room isn't available online any more. Please remove it." };
    if (type.hall) {
      const taken = type.freeDays.length ? "Choose a day for the hall. The one you had isn't free, or isn't in your dates." : "The hall is already booked for these dates. Remove it or change the dates.";
      return { room, type, problem: dateProblem || type.freeDays.includes(room.day!) ? null : taken };
    }
    const short = nth > type.left ? (type.left ? `Only ${plural(type.left, "room")} of this type left for these dates. Remove one or change the dates.` : "Sold out for these dates. Remove it or change the dates.") : null;
    return { room, type, problem: (!dateProblem && short) || peopleProblem(type, room) };
  });
  const priced = lines.flatMap(({ room, type }) => (type ? [{ room, type, prices: nightly(type, room, extras) }] : []));
  const prices = priced.map((l) => l.prices);
  const plain = priceStay(prices, dateProblem ? { checkIn: today, checkOut: today } : stay);
  const lost = applied && couponProblem(applied.terms, plain.subtotalPaise);
  const price = applied && !lost && !dateProblem ? priceStay(prices, stay, applied.terms) : plain;
  const blocked = Boolean(dateProblem) || lines.some((l) => l.problem);

  const beds = cart.rooms.filter((r) => !isHall(r)).length;
  const { what } = placesIn(cart.rooms.map((r) => ({ hall: isHall(r) })));
  const now = dueNow(price.totalPaise, plan);
  const later = price.totalPaise - now;
  const choices = priced.map(({ room: { adults, children, bedding, day }, type }) => ({ typeId: type.id, adults, children, bedding, day }));
  const change = (at: number, room?: CartRoom) => saveCart({ ...cart, rooms: cart.rooms.toSpliced(at, 1, ...(room ? [room] : [])) });

  async function applyCoupon() {
    setBusy("coupon");
    const { result, error } = await send("/api/quote", { ...stay, rooms: choices, couponCode: code });
    setBusy("");
    setApplied(result ? { code: code.trim().toUpperCase(), terms: result.terms } : null);
    setCouponNote(result ? "" : error!);
  }

  function removeCoupon() {
    setApplied(null);
    setCode("");
    setCouponNote("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { guestName, email, phone, notes } = Object.fromEntries(new FormData(event.currentTarget));
    if (blocked) return setError(dateProblem ?? "Please fix what is marked in red first.");
    if (code.trim() && !applied) return setError("Apply your coupon code or clear it before you continue.");
    if (lost) return setError(`${lost} Remove it to continue.`);
    if (siteKey && !answer) return setError("Wait for the security check to finish, then press the button again.");
    setBusy("booking");
    setError("");
    const { result, error } = await send("/api/bookings", {
      guestName, email, phone, notes, ...stay, rooms: choices, plan, couponCode: applied?.code, robotAnswer: answer || undefined, expectedPaise: price.totalPaise,
    });
    if (result) {
      setLeaving(true);
      saveCart({ ...stay, rooms: [] });
      return router.push(`/booking/${result.token}`);
    }
    setError(error!);
    setBusy("");
    // Somebody may have taken a room, or a price may have changed.
    check(() => router.refresh());
    // Each answer works once, so the next try needs a new check.
    setAnswer("");
    setRound(round + 1);
  }

  const plans: [Plan, string, string][] = [
    ["full", "Book now", `Pay ${rupees(price.totalPaise)} today. Nothing more to pay for the stay.`],
    ["advance", "Reserve now", `Pay ${rupees(dueNow(price.totalPaise, "advance"))} today (${ADVANCE_PERCENT}%). Pay the other ${rupees(price.totalPaise - dueNow(price.totalPaise, "advance"))} later, online or in cash when you arrive.`],
  ];

  return (
    <form onSubmit={submit} className="mt-8 grid gap-6 lg:grid-cols-[1.45fr_1fr] lg:gap-8">
      <div className="grid min-w-0 content-start gap-6">
        <section aria-labelledby="cart-dates" className="panel">
          <h2 id="cart-dates" className="text-2xl">Dates</h2>
          <div className="mt-4 grid max-w-md grid-cols-2 gap-4"><StayDates today={today} stay={stay} onChange={(next) => { if (next.checkIn && next.checkOut) saveCart({ ...cart, ...next }); }} /></div>
          <p role="status" className="mt-2 font-semibold text-danger">{dateProblem}</p>
        </section>

        <section aria-labelledby="cart-rooms" className="panel">
          <h2 id="cart-rooms" className="text-2xl first-letter:uppercase">{what}</h2>
          <ul className={`divide-y divide-line ${checking ? "opacity-70" : ""}`}>
            {lines.map(({ room, type, problem }, i) => type?.hall
              ? <HallChoice key={i} room={room} type={type} problem={problem} onChange={(next) => change(i, next)} onRemove={() => change(i)} />
              : type ? <RoomChoices key={i} room={room} type={type} number={i + 1} extras={extras} problem={problem} onChange={(next) => change(i, next)} onRemove={() => change(i)} />
              : <li key={i} className="py-7"><p role="alert" className="font-semibold text-danger">{problem}</p><button type="button" className="link" onClick={() => change(i)}>Remove</button></li>)}
          </ul>
          {beds < MAX_ROOMS ? <Link className="btn-plain" href={`/rooms?${stayQuery(stay)}`}>{beds ? "Add another room" : "Add a room"}</Link>
            : <p>You can book up to {MAX_ROOMS} rooms online. For more, call <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.</p>}
        </section>

        <section aria-labelledby="cart-details" className="panel grid gap-5">
          <h2 id="cart-details" className="text-2xl">Your details</h2>
          <label className="font-semibold">Full name<input className="field mt-1 font-normal" name="guestName" autoComplete="name" required minLength={2} maxLength={100} /></label>
          <label className="font-semibold">Email<input className="field mt-1 font-normal" name="email" type="email" autoComplete="email" required maxLength={200} />
            <span className="mt-1 block font-normal text-muted">We send your confirmation here.</span></label>
          <label className="font-semibold">Phone<input className="field mt-1 font-normal" name="phone" type="tel" autoComplete="tel" required maxLength={25} /></label>
          <label className="font-semibold">Anything we should know? (optional)<textarea className="field mt-1 font-normal" name="notes" rows={3} maxLength={500} /></label>
        </section>

        <fieldset aria-labelledby="cart-pay" className="panel grid gap-3">
          <h2 id="cart-pay" className="mb-2 text-2xl">How would you like to pay?</h2>
          {plans.map(([value, label, text]) => (
            <label key={value} className="flex cursor-pointer gap-4 rounded-lg border-2 border-line p-4 has-checked:border-rust has-checked:bg-ivory">
              <input type="radio" name="plan" value={value} checked={plan === value} onChange={() => setPlan(value)} className="mt-1 size-5 shrink-0" />
              <span><strong>{label}</strong><span className="block">{text}</span></span>
            </label>
          ))}
        </fieldset>
      </div>

      <aside className="panel self-start">
        <StaySummary
          title="Your booking" {...stay} price={price} couponCode={applied?.code}
          rooms={priced.map(({ room, type, prices }, i) => ({ key: String(i), name: type.name, detail: roomDetails({ ...room, hall: type.hall, checkIn: type.freeDays.includes(room.day!) ? room.day : undefined }), paise: dateProblem ? 0 : lineTotal(prices, stay) }))}
          after={[["To pay today", rupees(now)], ...(later ? [["To pay later", rupees(later)] as [string, string]] : [])]}
        />
        <div className="mt-5">
          {applied ? (
            <p role="status">{lost ? <span className="font-semibold text-danger">{lost}</span> : <>Coupon <strong>{applied.code}</strong> applied.</>} <button type="button" className="link" onClick={removeCoupon}>Remove</button></p>
          ) : (
            <>
              <label htmlFor="coupon" className="font-semibold">Coupon code (optional)</label>
              <div className="mt-1 flex gap-3">
                <input id="coupon" className="field uppercase" value={code} maxLength={30} autoComplete="off" autoCapitalize="characters" onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (code.trim() && !blocked) void applyCoupon(); } }} aria-describedby="coupon-note" />
                <button type="button" className="btn-plain" disabled={!code.trim() || busy !== "" || blocked} onClick={applyCoupon}>{busy === "coupon" ? "Checking…" : "Apply"}</button>
              </div>
              <p id="coupon-note" role="status" className="mt-2 font-semibold text-danger">{couponNote}</p>
            </>
          )}
        </div>
        <p className="mt-5 text-muted">
          By continuing you agree to the <Link className="link" href="/policies/terms">terms</Link>,{" "}
          <Link className="link" href="/policies/booking">booking policy</Link> and{" "}
          <Link className="link" href="/policies/cancellation">cancellation policy</Link>. The{" "}
          <Link className="link" href="/policies/privacy">privacy policy</Link> says how we use your details. We hold your booking for {HOLD_MINUTES} minutes while you pay.
        </p>
        {payable && siteKey && <RobotCheck key={round} siteKey={siteKey} onAnswer={setAnswer} />}
        {error && <p role="alert" className="mt-4 font-semibold text-danger">{error}</p>}
        {payable ? <button className="btn mt-5 w-full" disabled={busy !== ""}>{busy === "booking" ? "Holding your booking…" : "Continue to payment"}</button>
          : <p className="mt-5 font-semibold">Online payment isn&apos;t available right now. Please call <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a> to book.</p>}
      </aside>
    </form>
  );
}
