import { and, asc, eq, gt } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { bookings, rooms as roomTable, type Room } from "@/db/schema";
import { addDays, formatDate, today } from "@/lib/dates";
import { rupees } from "@/lib/format";
import { photoChoices } from "@/lib/rooms";
import { requireStaff } from "@/lib/staff";
import { closeRoom, openRoom, saveRoom } from "../../actions";

function RoomForm({ room: r }: { room?: Room }) {
  return (
    <ActionForm action={saveRoom} submit={r ? "Save" : "Add room"} footerClass="sm:col-span-2" className="grid max-w-3xl gap-5 py-5 sm:grid-cols-2">
      {r && <input type="hidden" name="id" value={r.id} />}
      <label className="font-semibold">Room number<input className="field mt-1 font-normal" name="number" maxLength={10} defaultValue={r?.number} required /></label>
      <label className="font-semibold">Room name<input className="field mt-1 font-normal" name="name" maxLength={80} defaultValue={r?.name} required /></label>
      <label className="font-semibold">Price a night (₹)<input className="field mt-1 font-normal" type="number" name="price" min={100} step="0.01" defaultValue={r && r.pricePaise / 100} required /></label>
      <label className="font-semibold">Most guests<input className="field mt-1 font-normal" type="number" name="maxGuests" min={1} max={20} defaultValue={r?.maxGuests ?? 2} required /></label>
      <label className="font-semibold">Description<textarea className="field mt-1 font-normal" name="description" rows={5} maxLength={600} defaultValue={r?.description} /></label>
      <label className="font-semibold">Facilities, one on each line<textarea className="field mt-1 font-normal" name="facilities" rows={5} maxLength={1000} defaultValue={r?.facilities.join("\n")} /></label>
      <label className="font-semibold">Photos<select className="field mt-1 font-normal" name="photoSet" defaultValue={r?.photoSet ?? ""}>
        <option value="">No photo yet</option>
        {photoChoices.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
      </select></label>
      <label className="font-semibold">Order on the page<input className="field mt-1 font-normal" type="number" name="sort" min={0} max={999} defaultValue={r?.sort ?? 0} required /></label>
      <label className="flex items-center gap-3 font-semibold sm:col-span-2"><input type="checkbox" name="active" defaultChecked={r?.active ?? true} className="size-5" />Sell on the website</label>
    </ActionForm>
  );
}

export default async function Rooms() {
  await requireStaff("manager");
  const db = await getDb();
  const closures = await db.select({ booking: bookings, number: roomTable.number }).from(bookings).innerJoin(roomTable, eq(bookings.roomId, roomTable.id))
    .where(and(eq(bookings.source, "closure"), eq(bookings.status, "confirmed"), gt(bookings.checkOut, today()))).orderBy(asc(bookings.checkIn));
  const rooms = await db.select().from(roomTable).orderBy(asc(roomTable.sort), asc(roomTable.number));
  return (
    <>
      <h1 className="text-4xl">Rooms and prices</h1>
      <p className="mt-3 max-w-xl">One entry for each real room. Changes apply to new bookings straight away; bookings already made keep their price.</p>
      <div className="mt-8 divide-y divide-line border-y border-line">
        {rooms.map((r) => (
          <details key={r.id}>
            <summary className="py-4 text-lg"><strong>{r.number}</strong> · {r.name} · {rupees(r.pricePaise)}{!r.active && " · not on the website"}</summary>
            <RoomForm room={r} />
          </details>
        ))}
      </div>
      <h2 className="mt-12 text-2xl">Add a room</h2>
      <RoomForm key={rooms.length} />

      <section id="closures" className="mt-12 border-t border-line pt-10">
        <h2 className="text-2xl">Close a room for repairs</h2>
        <p className="mt-3 max-w-xl">Nobody can book the room for those nights. Any booking already there stays, so move or cancel it first.</p>
        {closures.length > 0 && (
          <ul className="mt-6 divide-y divide-line border-y border-line">
            {closures.map(({ booking: c, number }) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 py-4">
                <p><strong>{number}</strong> · {formatDate(c.checkIn)}, reopens {formatDate(c.checkOut)} · {c.guestName}</p>
                <ActionForm action={openRoom} plain submit="Open again" confirm={`Open room ${number} again?`}><input type="hidden" name="id" value={c.id} /></ActionForm>
              </li>
            ))}
          </ul>
        )}
        {rooms.length > 0 && (
          <ActionForm key={closures.length} action={closeRoom} submit="Close room" footerClass="sm:col-span-2" className="mt-6 grid max-w-3xl gap-5 sm:grid-cols-2">
            <label className="font-semibold">Room<select className="field mt-1 font-normal" name="roomId">{rooms.map((r) => <option key={r.id} value={r.id}>{r.number} · {r.name}</option>)}</select></label>
            <label className="font-semibold">Reason<input className="field mt-1 font-normal" name="reason" minLength={2} maxLength={100} required /></label>
            <label className="font-semibold">First night closed<input className="field mt-1 font-normal" type="date" name="checkIn" min={today()} defaultValue={today()} required /></label>
            <label className="font-semibold">Reopens on<input className="field mt-1 font-normal" type="date" name="checkOut" min={addDays(today(), 1)} defaultValue={addDays(today(), 1)} required /></label>
          </ActionForm>
        )}
      </section>
    </>
  );
}
