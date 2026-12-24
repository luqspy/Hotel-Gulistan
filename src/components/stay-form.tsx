"use client";

import { useState } from "react";
import { MAX_DAYS_AHEAD } from "@/lib/hotel";
import { addDays } from "@/lib/dates";

export type Stay = { checkIn: string; checkOut: string; guests: number; rooms: number };

/** A plain GET form, so it also works before JavaScript loads. */
export function StayForm({ today, stay, room }: { today: string; stay?: Partial<Stay>; room?: string }) {
  const [checkIn, setCheckIn] = useState(stay?.checkIn ?? today);
  const [checkOut, setCheckOut] = useState(stay?.checkOut ?? addDays(today, 1));

  return (
    <form action="/book" className="grid grid-cols-2 items-end gap-x-4 gap-y-3 lg:grid-cols-[1.3fr_1.3fr_0.7fr_0.7fr_auto]">
      {room && <input type="hidden" name="room" value={room} />}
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
      <label className="font-semibold">
        Guests
        <input className="field mt-1 font-normal" type="number" name="guests" min={1} max={30} required defaultValue={stay?.guests ?? 2} />
      </label>
      <label className="font-semibold">
        Rooms
        <input className="field mt-1 font-normal" type="number" name="rooms" min={1} max={10} required defaultValue={stay?.rooms ?? 1} />
      </label>
      <button className="btn col-span-2 lg:col-span-1">Check rooms</button>
    </form>
  );
}
