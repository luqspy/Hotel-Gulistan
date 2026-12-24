import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { roomTypes } from "@/db/schema";
import { addDays, today } from "@/lib/dates";
import { requireStaff } from "@/lib/staff";
import { addBooking } from "../../actions";

export default async function NewBooking() {
  await requireStaff();
  const rooms = await (await getDb()).select().from(roomTypes).orderBy(roomTypes.sort);
  return (
    <>
      <h1 className="text-4xl">Add a booking</h1>
      <p className="mt-3 max-w-xl">Add phone, walk-in and travel-site bookings here so the website doesn&apos;t sell the same room. Use it to close a room for repairs too.</p>
      <ActionForm action={addBooking} submit="Add booking" footerClass="sm:col-span-2" className="mt-8 grid max-w-xl gap-5 sm:grid-cols-2">
        <label className="font-semibold sm:col-span-2">Room<select className="field mt-1 font-normal" name="roomTypeId">{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label className="font-semibold">Check-in<input className="field mt-1 font-normal" type="date" name="checkIn" required min={today()} defaultValue={today()} /></label>
        <label className="font-semibold">Check-out<input className="field mt-1 font-normal" type="date" name="checkOut" required min={addDays(today(), 1)} defaultValue={addDays(today(), 1)} /></label>
        <label className="font-semibold">Rooms<input className="field mt-1 font-normal" type="number" name="rooms" min={1} max={50} defaultValue={1} required /></label>
        <label className="font-semibold">Guests<input className="field mt-1 font-normal" type="number" name="guests" min={1} max={100} defaultValue={2} required /></label>
        <label className="font-semibold">Guest name or reason<input className="field mt-1 font-normal" name="guestName" required minLength={2} maxLength={100} /></label>
        <label className="font-semibold">Phone (optional)<input className="field mt-1 font-normal" type="tel" name="phone" maxLength={25} /></label>
        <label className="font-semibold sm:col-span-2">Notes (optional)<textarea className="field mt-1 font-normal" name="notes" rows={3} maxLength={500} /></label>
      </ActionForm>
    </>
  );
}
