import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { addDays, isDate, today } from "@/lib/dates";
import { listRooms } from "@/lib/desk";
import { requireStaff } from "@/lib/staff";
import { addBooking } from "../../actions";

export default async function NewBooking({ searchParams }: PageProps<"/staff/new">) {
  await requireStaff();
  const { room, date } = await searchParams;
  const places = await listRooms(await getDb());
  const rooms = places.filter((r) => !r.hall);
  const halls = places.filter((r) => r.hall);
  const types = [...new Set(rooms.map((r) => r.name))];
  const start = isDate(date) && date >= today() ? date : today();
  return (
    <>
      <h1 className="text-4xl">Add a booking</h1>
      <p className="mt-3 max-w-xl">Add phone, walk-in and travel-site bookings here so the website doesn&apos;t sell the same room.</p>
      <ActionForm action={addBooking} submit="Add booking" footerClass="sm:col-span-2" className="panel mt-8 grid max-w-3xl gap-5 sm:grid-cols-2">
        <fieldset className="sm:col-span-2">
          <legend className="font-semibold">Rooms</legend>
          {types.map((type) => (
            <div key={type} className="mt-3">
              <p className="text-muted">{type}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {rooms.filter((r) => r.name === type).map((r) => <label key={r.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border-[1.5px] border-line px-3 has-checked:border-rust has-checked:bg-ivory"><input type="checkbox" className="size-5" name="roomId" value={r.id} defaultChecked={r.number === room} /><strong>{r.number}</strong></label>)}
              </div>
            </div>
          ))}
        </fieldset>
        <label className="font-semibold">Check-in<input className="field mt-1 font-normal" type="date" name="checkIn" required min={today()} defaultValue={start} /></label>
        <label className="font-semibold">Check-out<input className="field mt-1 font-normal" type="date" name="checkOut" required min={addDays(today(), 1)} defaultValue={addDays(start, 1)} /></label>
        <label className="font-semibold">Guests<input className="field mt-1 font-normal" type="number" name="guests" min={1} max={20} defaultValue={2} required /></label>
        <label className="font-semibold">Phone (optional)<input className="field mt-1 font-normal" type="tel" name="phone" maxLength={25} /></label>
        <label className="font-semibold sm:col-span-2">Guest name<input className="field mt-1 font-normal" name="guestName" required minLength={2} maxLength={100} /></label>
        {halls.map((h) => (
          <div key={h.id} className="grid gap-x-5 rounded-lg bg-sand p-4 sm:col-span-2 sm:grid-cols-2 sm:items-end">
            <label className="flex min-h-12 items-center gap-3 font-semibold"><input type="checkbox" className="size-5" name="roomId" value={h.id} defaultChecked={h.number === room} />{h.name}</label>
            <label className="font-semibold">Day of the hall<span className="block text-base font-normal text-muted">Empty means the check-in day.</span><input className="field mt-1 font-normal" type="date" name="hallDay" min={today()} /></label>
          </div>
        ))}
        <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" className="size-5" name="bedding" />Extra bedding in the rooms</label>
        <label className="font-semibold sm:col-span-2">Total price for the stay, ₹ (optional)<span className="block text-base font-normal text-muted">Leave empty if a travel site collects the money. Payments are recorded on the next page.</span><input className="field mt-1 font-normal" type="number" name="total" min={1} step="0.01" /></label>
        <label className="font-semibold sm:col-span-2">Notes (optional)<textarea className="field mt-1 font-normal" name="notes" rows={3} maxLength={500} /></label>
      </ActionForm>
    </>
  );
}
