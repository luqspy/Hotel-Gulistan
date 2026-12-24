import { asc } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { rooms as roomTable } from "@/db/schema";
import { addDays, isDate, today } from "@/lib/dates";
import { requireStaff } from "@/lib/staff";
import { addBooking } from "../../actions";

export default async function NewBooking({ searchParams }: PageProps<"/staff/new">) {
  await requireStaff();
  const { room, date } = await searchParams;
  const rooms = await (await getDb()).select().from(roomTable).orderBy(asc(roomTable.sort), asc(roomTable.number));
  const start = isDate(date) && date >= today() ? date : today();
  return (
    <>
      <h1 className="text-4xl">Add a booking</h1>
      <p className="mt-3 max-w-xl">Add phone, walk-in and travel-site bookings here so the website doesn&apos;t sell the same room.</p>
      <ActionForm action={addBooking} submit="Add booking" footerClass="sm:col-span-2" className="mt-8 grid max-w-xl gap-5 sm:grid-cols-2">
        <label className="font-semibold sm:col-span-2">Room<select className="field mt-1 font-normal" name="roomId" defaultValue={rooms.find((r) => r.number === room)?.id}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.number} · {r.name}</option>)}</select></label>
        <label className="font-semibold">Check-in<input className="field mt-1 font-normal" type="date" name="checkIn" required min={today()} defaultValue={start} /></label>
        <label className="font-semibold">Check-out<input className="field mt-1 font-normal" type="date" name="checkOut" required min={addDays(today(), 1)} defaultValue={addDays(start, 1)} /></label>
        <label className="font-semibold">Guests<input className="field mt-1 font-normal" type="number" name="guests" min={1} max={20} defaultValue={2} required /></label>
        <label className="font-semibold">Phone (optional)<input className="field mt-1 font-normal" type="tel" name="phone" maxLength={25} /></label>
        <label className="font-semibold sm:col-span-2">Guest name<input className="field mt-1 font-normal" name="guestName" required minLength={2} maxLength={100} /></label>
        <label className="font-semibold sm:col-span-2">Total price for the stay, ₹ (optional)<span className="block text-base font-normal text-muted">Leave empty if a travel site collects the money. Payments are recorded on the next page.</span><input className="field mt-1 font-normal" type="number" name="total" min={1} step="0.01" /></label>
        <label className="font-semibold sm:col-span-2">Notes (optional)<textarea className="field mt-1 font-normal" name="notes" rows={3} maxLength={500} /></label>
      </ActionForm>
    </>
  );
}
