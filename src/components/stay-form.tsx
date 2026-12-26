"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addDays } from "@/lib/dates";
import { MAX_DAYS_AHEAD } from "@/lib/hotel";
import type { Stay } from "@/lib/stay-params";

/** Check-in and check-out. Moving check-in past check-out moves check-out too. */
export function StayDates({ today, stay, onChange }: { today: string; stay: Stay; onChange: (stay: Stay) => void }) {
  return (
    <>
      <label className="font-semibold">
        Check-in
        <input
          className="field mt-1 font-normal" type="date" name="checkIn" required min={today} max={addDays(today, MAX_DAYS_AHEAD)} value={stay.checkIn}
          onChange={(e) => { const checkIn = e.target.value; onChange({ checkIn, checkOut: checkIn && checkIn >= stay.checkOut ? addDays(checkIn, 1) : stay.checkOut }); }}
        />
      </label>
      <label className="font-semibold">
        Check-out
        <input
          className="field mt-1 font-normal" type="date" name="checkOut" required min={addDays(stay.checkIn || today, 1)} value={stay.checkOut}
          onChange={(e) => onChange({ ...stay, checkOut: e.target.value })}
        />
      </label>
    </>
  );
}

/** A plain GET form, so it also works before JavaScript loads. */
export function StayForm({ today, stay: start, action, className = "" }: { today: string; stay: Stay; action: string; className?: string }) {
  const [stay, setStay] = useState(start);
  const router = useRouter();
  const [loading, load] = useTransition();

  /** Same address the plain form would open, but without reloading the whole site. */
  function open(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    load(() => router.push(`${action}?${new URLSearchParams(stay)}`, { scroll: false }));
  }

  return (
    <form action={action} onSubmit={open} aria-busy={loading} className={`grid grid-cols-2 items-end gap-x-4 gap-y-3 aria-busy:opacity-60 ${className}`}>
      <StayDates today={today} stay={stay} onChange={setStay} />
      <button className="btn max-lg:col-span-full">{loading ? "Checking…" : "Check dates"}</button>
    </form>
  );
}
