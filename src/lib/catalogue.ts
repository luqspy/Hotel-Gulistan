import { and, asc, eq, gt, inArray, lt, ne, or } from "drizzle-orm";
import type { Db } from "@/db";
import { bookedRooms, bookings, extras, photos, rooms, roomTypes, type Extras } from "@/db/schema";

type Reader = Pick<Db, "select" | "selectDistinct">;
type Stay = { checkIn: string; checkOut: string };

/** A booking that keeps others out of its rooms: confirmed, or held with time left. */
export const active = (now: Date) => or(eq(bookings.status, "confirmed"), and(eq(bookings.status, "held"), gt(bookings.holdExpiresAt, now)));

/** The rooms somebody has on any night of the stay. `ignoreId` is a booking that doesn't count. */
export async function busyRooms(db: Reader, stay: Stay, now = new Date(), ignoreId?: string) {
  const taken = await db.selectDistinct({ id: bookedRooms.roomId }).from(bookedRooms).innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id))
    .where(and(lt(bookedRooms.checkIn, stay.checkOut), gt(bookedRooms.checkOut, stay.checkIn), active(now), ignoreId ? ne(bookings.id, ignoreId) : undefined));
  return new Set(taken.map((t) => t.id));
}

const onSale = and(eq(roomTypes.active, true), eq(roomTypes.removed, false));

/** Rooms the website may sell that are free on every night of the stay. */
export async function freeRooms(db: Reader, stay: Stay, now = new Date()) {
  const [all, busy] = await Promise.all([
    db.select({ room: rooms }).from(rooms).innerJoin(roomTypes, eq(rooms.typeId, roomTypes.id))
      .where(and(eq(rooms.active, true), eq(rooms.removed, false), onSale)).orderBy(asc(rooms.sort), asc(rooms.number)),
    busyRooms(db, stay, now),
  ]);
  return all.map((r) => r.room).filter((room) => !busy.has(room.id));
}

export type Photo = Pick<typeof photos.$inferSelect, "id" | "typeId" | "alt" | "width" | "height">;

/** Without the picture itself, which /photos/<id> serves. */
export const listPhotos = (db: Reader, typeIds: string[]): Promise<Photo[]> =>
  db.select({ id: photos.id, typeId: photos.typeId, alt: photos.alt, width: photos.width, height: photos.height }).from(photos)
    .where(inArray(photos.typeId, typeIds)).orderBy(asc(photos.sort), asc(photos.id));

export const typesOnSale = (db: Reader) => db.select().from(roomTypes).where(onSale).orderBy(asc(roomTypes.sort), asc(roomTypes.name));

/** Every type on sale, with its photos and how many rooms are left for the stay. */
export async function availability(db: Reader, stay: Stay, now = new Date()) {
  const [types, free] = await Promise.all([typesOnSale(db), freeRooms(db, stay, now)]);
  const pictures = types.length ? await listPhotos(db, types.map((t) => t.id)) : [];
  return types.map((type) => ({ ...type, left: free.filter((r) => r.typeId === type.id).length, photos: pictures.filter((p) => p.typeId === type.id) }));
}
export type TypeOnSale = Awaited<ReturnType<typeof availability>>[number];

export async function getExtras(db: Reader): Promise<Extras> {
  const [row] = await db.select().from(extras);
  return row;
}

export async function findType(db: Reader, slug: string) {
  const [type] = await db.select().from(roomTypes).where(and(eq(roomTypes.slug, slug), onSale));
  return type ?? null;
}
