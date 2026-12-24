"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addDays } from "@/lib/dates";
import { MAX_DAYS_AHEAD } from "@/lib/hotel";
import type { Stay } from "@/lib/stay-params";

type Props = { today: string; stay?: Stay; action?: string; maxGuests?: number; className?: string; children?: React.ReactNode };

/** A plain GET form, so it also works before JavaScript loads. Children replace the search button. */
export function StayForm({ today, stay, action = "/rooms", maxGuests = 20, className = "lg:grid-cols-[1.3fr_1.3fr_0.7fr_auto]", children }: Props) {
  const [checkIn, setCheckIn] = useState(stay?.checkIn ?? today);
  const [checkOut, setCheckOut] = useState(stay?.checkOut ?? addDays(today, 1));

  const router = useRouter();
  const [loading, load] = useTransition();

  /** Same address the plain form would open, but without reloading the whole site. */
  function open(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { submitter } = event.nativeEvent as SubmitEvent;
    const query = new URLSearchParams([...new FormData(event.currentTarget, submitter)].map(([k, v]) => [k, String(v)]));
    load(() => router.push(`${action}?${query}`));
  }

  return (
    <form action={action} onSubmit={children ? open : undefined} aria-busy={loading} className={`grid aria-busy:opacity-60 grid-cols-2 items-end gap-x-4 gap-y-3 ${className}`}>
      <label className="font-semibold">
        Check-in
        <input
          className="field mt-1 font-normal" type="date" name="checkIn" required
          min={today} max={addDays(today, MAX_DAYS_AHEAD)} value={checkIn}
          onChange={(e) => {
            const next = e.target.value;
            setCheckIn(next);
            if (next && next >= checkOut) setCheckOut(addDays(next, 1));
          }}
        />
      </label>
      <label className="font-semibold">
        Check-out
        <input
          className="field mt-1 font-normal" type="date" name="checkOut" required
          min={addDays(checkIn || today, 1)} value={checkOut} onChange={(e) => setCheckOut(e.target.value)}
        />
      </label>
      <label className={`font-semibold ${children ? "col-span-full" : ""}`}>
        Guests
        <input className="field mt-1 font-normal" type="number" name="guests" min={1} max={maxGuests} required defaultValue={Math.min(stay?.guests ?? 2, maxGuests)} />
      </label>
      {children ?? <button className="btn">Search{" "}<span className="hidden sm:inline">availability</span></button>}
    </form>
  );
}
