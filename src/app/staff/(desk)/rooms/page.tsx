import { asc } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { rooms as roomTable, type Room } from "@/db/schema";
import { rupees } from "@/lib/format";
import { photoChoices } from "@/lib/rooms";
import { requireStaff } from "@/lib/staff";
import { saveRoom } from "../../actions";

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
  await requireStaff();
  const rooms = await (await getDb()).select().from(roomTable).orderBy(asc(roomTable.sort), asc(roomTable.number));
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
    </>
  );
}
