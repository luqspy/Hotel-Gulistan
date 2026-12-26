import { roomLabel } from "@/lib/rooms";
import { bookingStates, moneyStates, type Filters } from "@/lib/desk";

/** The same choices for searching bookings and for the Excel file. */
export function BookingFilters({ filters: f = {}, rooms }: { filters?: Filters; rooms: { number: string; name: string; hall: boolean }[] }) {
  return (
    <>
      <label className="font-semibold">Check-in from<input className="field mt-1 font-normal" type="date" name="from" defaultValue={f.from} /></label>
      <label className="font-semibold">Check-in to<input className="field mt-1 font-normal" type="date" name="to" defaultValue={f.to} /></label>
      <label className="font-semibold">Room<select className="field mt-1 font-normal" name="room" defaultValue={f.room ?? ""}><option value="">All rooms</option>{rooms.map((r) => <option key={r.number} value={r.number}>{roomLabel(r)}</option>)}</select></label>
      <label className="font-semibold">Booking status<select className="field mt-1 font-normal" name="status" defaultValue={f.status ?? ""}><option value="">Any</option>{Object.entries(bookingStates).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="font-semibold">Payment status<select className="field mt-1 font-normal" name="money" defaultValue={f.money ?? ""}><option value="">Any</option>{moneyStates.map((m) => <option key={m}>{m}</option>)}</select></label>
    </>
  );
}
