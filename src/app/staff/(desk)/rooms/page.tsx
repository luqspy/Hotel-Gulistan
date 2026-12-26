import { and, asc, eq, gt } from "drizzle-orm";
import Image from "next/image";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { PhotoUpload } from "@/components/photo-upload";
import { getDb } from "@/db";
import { bookedRooms, bookings, rooms as roomTable, roomTypes, type RoomType } from "@/db/schema";
import { getExtras, listPhotos, type Photo } from "@/lib/catalogue";
import { addDays, formatDate, today } from "@/lib/dates";
import { listRooms } from "@/lib/desk";
import { plural, rupees } from "@/lib/format";
import { CHILD_UNDER } from "@/lib/hotel";
import { per, roomLabel } from "@/lib/rooms";
import { requireStaff } from "@/lib/staff";
import { changePhoto, closeRoom, openRoom, removeRoom, removeType, saveExtras, saveRoom, saveType } from "../../actions";

type Room = Awaited<ReturnType<typeof listRooms>>[number];
const Id = ({ value }: { value: string }) => <input type="hidden" name="id" value={value} />;
const tick = "flex min-h-12 items-center gap-3 font-semibold";

function TypeForm({ type: t }: { type?: RoomType }) {
  const hall = t?.hall;
  return (
    <ActionForm action={saveType} submit={t ? "Save" : "Add room type"} footerClass="sm:col-span-2" className="grid max-w-3xl gap-5 py-5 sm:grid-cols-2">
      {t && <Id value={t.id} />}
      <label className="font-semibold">Name<input className="field mt-1 font-normal" name="name" maxLength={60} defaultValue={t?.name} required /></label>
      <label className="font-semibold">{hall ? "Price a day (₹)" : "Price a night (₹)"}<input className="field mt-1 font-normal" type="number" name="price" min={100} step="0.01" defaultValue={t && t.pricePaise / 100} required /></label>
      {hall ? <><input type="hidden" name="adults" value={1} /><input type="hidden" name="children" value={0} /><input type="hidden" name="beds" value="" /></> : <>
      <label className="font-semibold">Adults<input className="field mt-1 font-normal" type="number" name="adults" min={1} max={9} defaultValue={t?.adults ?? 2} required /></label>
      <label className="font-semibold">Children under {CHILD_UNDER} on top<input className="field mt-1 font-normal" type="number" name="children" min={0} max={9} defaultValue={t?.children ?? 1} required /></label>
      <label className="font-semibold">Beds<input className="field mt-1 font-normal" name="beds" maxLength={80} placeholder="One double bed" defaultValue={t?.beds} /></label>
      </>}
      <label className="font-semibold">Order on the page<input className="field mt-1 font-normal" type="number" name="sort" min={0} max={999} defaultValue={t?.sort ?? 50} required /></label>
      <label className="font-semibold">Description<textarea className="field mt-1 font-normal" name="description" rows={5} maxLength={600} defaultValue={t?.description} /></label>
      <label className="font-semibold">Facilities, one on each line<textarea className="field mt-1 font-normal" name="facilities" rows={5} maxLength={1000} defaultValue={t?.facilities.join("\n")} /></label>
      {!hall && <label className={tick}><input type="checkbox" name="bedding" defaultChecked={t?.bedding} className="size-5" />Guests can add extra bedding</label>}
      <label className={tick}><input type="checkbox" name="active" defaultChecked={t?.active ?? true} className="size-5" />Sell on the website</label>
      {!t && <label className={tick}><input type="checkbox" name="hall" className="size-5" />This is a hall, booked by the day</label>}
    </ActionForm>
  );
}

function Photos({ type, photos }: { type: RoomType; photos: Photo[] }) {
  return (
    <section className="border-t border-line py-6">
      <h3 className="text-xl">Photos</h3>
      <p className="mt-1 text-muted">The first is the main photo. Guests slide through the rest.</p>
      <ul className="mt-4 grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
        {photos.map((p, i) => (
          <li key={p.id}>
            <Image src={`/photos/${p.id}`} alt={p.alt} width={p.width} height={p.height} sizes="14rem" className="aspect-[4/3] w-full rounded-lg object-cover" />
            {i > 0 && <ActionForm action={changePhoto} plain submit="Make main photo"><Id value={p.id} /><input type="hidden" name="do" value="first" /></ActionForm>}
            <ActionForm action={changePhoto} plain submit="Delete" confirm="Delete this photo? This can't be undone."><Id value={p.id} /><input type="hidden" name="do" value="delete" /></ActionForm>
          </li>
        ))}
      </ul>
      <PhotoUpload typeId={type.id} name={type.name} />
    </section>
  );
}

function RoomFields({ room, typeId, types }: { room?: Room; typeId: string; types: RoomType[] }) {
  return (
    <>
      <label className="font-semibold">Room number<input className="field mt-1 font-normal" name="number" maxLength={10} defaultValue={room?.number} required /></label>
      <label className="font-semibold">Type<select className="field mt-1 font-normal" name="typeId" defaultValue={typeId}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <label className={tick}><input type="checkbox" name="active" defaultChecked={room?.active ?? true} className="size-5" />Sell on the website</label>
    </>
  );
}

export default async function Rooms() {
  await requireStaff("manager");
  const db = await getDb();
  const [types, rooms, extras, closures] = await Promise.all([
    db.select().from(roomTypes).where(eq(roomTypes.removed, false)).orderBy(asc(roomTypes.sort), asc(roomTypes.name)),
    listRooms(db),
    getExtras(db),
    db.select({ booking: bookings, number: roomTable.number }).from(bookedRooms).innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id)).innerJoin(roomTable, eq(bookedRooms.roomId, roomTable.id))
      .where(and(eq(bookings.source, "closure"), eq(bookings.status, "confirmed"), gt(bookings.checkOut, today()))).orderBy(asc(bookings.checkIn)),
  ]);
  const photos = types.length ? await listPhotos(db, types.map((t) => t.id)) : [];
  const offered = types.filter((t) => t.bedding);
  const grid = "grid max-w-3xl items-end gap-4 sm:grid-cols-3";

  return (
    <>
      <h1 className="text-4xl">Rooms and prices</h1>
      <p className="mt-3 max-w-xl">Guests choose a type, and never see room numbers. Changes apply to new bookings straight away; bookings already made keep their price.</p>

      <section className="panel mt-8">
        <h2 className="text-2xl">Rooms and halls</h2>
        <p className="mt-1 text-muted">{plural(rooms.filter((r) => !r.hall).length, "room")} in the hotel.</p>
        <div className="mt-4 divide-y divide-line border-t border-line">
          {types.map((t) => {
            const mine = rooms.filter((r) => r.typeId === t.id);
            const pictures = photos.filter((p) => p.typeId === t.id);
            return (
              <details key={t.id}>
                <summary className="py-4 text-lg"><strong>{t.name}</strong> · {rupees(t.pricePaise)} {per(t)}{!t.hall && ` · ${plural(mine.length, "room")}`}{!t.hall && mine.length > 0 && <span className="block text-base text-muted">{mine.map((r) => r.number).join(", ")}</span>}{!t.active && " · not on the website"}</summary>
                <TypeForm type={t} />
                <Photos type={t} photos={pictures} />
                <section className="border-t border-line py-6">
                  <h3 className="text-xl">{t.hall ? "The hall" : "Rooms of this type"}</h3>
                  <ul className="mt-3 divide-y divide-line">
                    {mine.map((r) => (
                      <li key={r.id}>
                        <details>
                          <summary className="py-3"><strong>{r.number}</strong>{!r.active && " · not on the website"}</summary>
                          <ActionForm action={saveRoom} submit="Save" footerClass="sm:col-span-3" className={grid}><Id value={r.id} /><RoomFields room={r} typeId={t.id} types={types.filter((x) => x.hall === t.hall)} /></ActionForm>
                          <ActionForm action={removeRoom} plain submit="Remove this room" confirm={`Remove room ${r.number}? Its old bookings stay on record.`} className="py-4"><Id value={r.id} /></ActionForm>
                        </details>
                      </li>
                    ))}
                  </ul>
                  {!(t.hall && mine.length) && <><h4 className="mt-6 font-semibold">{t.hall ? "Add the hall" : "Add a room"}</h4>
                  <ActionForm key={mine.length} action={saveRoom} submit="Add room" footerClass="sm:col-span-3" className={`mt-3 ${grid}`}><RoomFields typeId={t.id} types={types.filter((x) => x.hall === t.hall)} /></ActionForm></>}
                </section>
                {!mine.length && <ActionForm action={removeType} plain submit={`Remove ${t.name}`} confirm={`Remove ${t.name}? Old bookings stay on record.`} className="border-t border-line py-5"><Id value={t.id} /></ActionForm>}
              </details>
            );
          })}
        </div>
        <details className="mt-6">
          <summary className="link py-2">Add a room type</summary>
          <TypeForm key={types.length} />
        </details>
      </section>

      <section className="panel mt-5">
        <h2 className="text-2xl">Extra bedding</h2>
        <p className="mt-1 text-muted">Offered in {offered.length ? offered.map((t) => t.name).join(", ") : "no room type yet"}. Tick it in a room type to offer it there.</p>
        <ActionForm key={extras.beddingPaise} action={saveExtras} submit="Save" className="mt-4 grid max-w-sm gap-4">
          <label className="font-semibold">Price a night (₹)<input className="field mt-1 font-normal" type="number" name="bedding" min={1} step="0.01" defaultValue={extras.beddingPaise / 100} required /></label>
        </ActionForm>
      </section>

      <section id="closures" className="panel mt-5">
        <h2 className="text-2xl">Close a room or hall</h2>
        <p className="mt-3 max-w-xl">Nobody can book it for those nights, for example during repairs. If a guest already has it, open their booking and move them to another room first.</p>
        {closures.length > 0 && (
          <ul className="mt-6 divide-y divide-line border-y border-line">
            {closures.map(({ booking: c, number }) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 py-4">
                <p><strong>{number}</strong> · {formatDate(c.checkIn)}, reopens {formatDate(c.checkOut)} · {c.guestName}</p>
                <ActionForm action={openRoom} plain submit="Open again" confirm={`Open room ${number} again?`}><Id value={c.id} /></ActionForm>
              </li>
            ))}
          </ul>
        )}
        {rooms.length > 0 && (
          <ActionForm key={closures.length} action={closeRoom} submit="Close room" footerClass="sm:col-span-2" className="mt-6 grid max-w-3xl gap-5 sm:grid-cols-2">
            <label className="font-semibold">Room<select className="field mt-1 font-normal" name="roomId">{rooms.map((r) => <option key={r.id} value={r.id}>{roomLabel(r)}</option>)}</select></label>
            <label className="font-semibold">Reason<input className="field mt-1 font-normal" name="reason" minLength={2} maxLength={100} required /></label>
            <label className="font-semibold">First night closed<input className="field mt-1 font-normal" type="date" name="checkIn" min={today()} defaultValue={today()} required /></label>
            <label className="font-semibold">Reopens on<input className="field mt-1 font-normal" type="date" name="checkOut" min={addDays(today(), 1)} defaultValue={addDays(today(), 1)} required /></label>
          </ActionForm>
        )}
        <p className="mt-6"><Link className="link" href="/staff/availability">See who is in each room</Link></p>
      </section>
    </>
  );
}
