import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { roomTypes } from "@/db/schema";
import { requireStaff } from "@/lib/staff";
import { saveRoom } from "../../actions";

export default async function Rooms() {
  await requireStaff();
  const rooms = await (await getDb()).select().from(roomTypes).orderBy(roomTypes.sort);
  return (
    <>
      <h1 className="text-4xl">Rooms and prices</h1>
      <p className="mt-3 max-w-xl">Changes apply to new bookings straight away. Paid bookings keep their price.</p>
      {rooms.map((r) => (
        <section key={r.id} className="mt-10 border-t border-line pt-6">
          <h2 className="text-2xl">{r.name}</h2>
          <ActionForm action={saveRoom} submit="Save" footerClass="sm:col-span-2" className="mt-4 grid max-w-3xl items-end gap-5 sm:grid-cols-3">
            <input type="hidden" name="id" value={r.id} />
            <label className="font-semibold">Price a night (₹)<input className="field mt-1 font-normal" type="number" name="price" min={1} step="0.01" defaultValue={r.pricePaise / 100} required /></label>
            <label className="font-semibold">How many rooms<input className="field mt-1 font-normal" type="number" name="inventory" min={0} max={200} defaultValue={r.inventory} required /></label>
            <label className="font-semibold">Guests per room<input className="field mt-1 font-normal" type="number" name="maxGuests" min={1} max={20} defaultValue={r.maxGuests} required /></label>
            <label className="flex items-center gap-3 font-semibold"><input type="checkbox" name="active" defaultChecked={r.active} className="size-5" />Sell on the website</label>
          </ActionForm>
        </section>
      ))}
    </>
  );
}
