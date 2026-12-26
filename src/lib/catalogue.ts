import { and, asc, eq, gt, inArray, lt, ne, or } from "drizzle-orm";
import type { Db } from "@/db";
import { bookedRooms, bookings, extras, photos, rooms, roomTypes, type Extras } from "@/db/schema";
import { daysOf, oneDay } from "./dates";

/** Whether two stays share a night. */
export const overlap = (a: Stay, b: Stay) => a.checkIn < b.checkOut && a.checkOut > b.checkIn;

type Reader = Pick<Db, "select" | "selectDistinct">;
type Stay = { checkIn: string; checkOut: string };

/** A booking that keeps others out of its rooms: confirmed, or held with time left. */
export const active = (now: Date) => or(eq(bookings.status, "confirmed"), and(eq(bookings.status, "held"), gt(bookings.holdExpiresAt, now)));

/** Who has which room, and when, on any night of the stay. `ignoreId` is a booking that doesn't count. */
export const taken = (db: Reader, stay: Stay, now = new Date(), ignoreId?: string) =>
  db.select({ id: bookedRooms.roomId, checkIn: bookedRooms.checkIn, checkOut: bookedRooms.checkOut }).from(bookedRooms).innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id))
    .where(and(lt(bookedRooms.checkIn, stay.checkOut), gt(bookedRooms.checkOut, stay.checkIn), active(now), ignoreId ? ne(bookings.id, ignoreId) : undefined));
export type Taken = Awaited<ReturnType<typeof taken>>;

export const isFree = (list: Taken, roomId: string, stay: Stay) => !list.some((t) => t.id === roomId && overlap(t, stay));

/** The rooms somebody has on any night of the stay. */
export const busyRooms = async (db: Reader, stay: Stay, now = new Date()) => new Set((await taken(db, stay, now)).map((t) => t.id));

const onSale = and(eq(roomTypes.active, true), eq(roomTypes.removed, false));

/** Every room the website may sell. */
const roomsOnSale = async (db: Reader) =>
  (await db.select({ room: rooms }).from(rooms).innerJoin(roomTypes, eq(rooms.typeId, roomTypes.id))
      .where(and(eq(rooms.active, true), eq(rooms.removed, false), onSale)).orderBy(asc(rooms.sort), asc(rooms.number))).map((r) => r.room);

/** Those that are free on every night of the stay. */
export async function freeRooms(db: Reader, stay: Stay, now = new Date()) {
  const [all, list] = await Promise.all([roomsOnSale(db), taken(db, stay, now)]);
  return all.filter((r) => isFree(list, r.id, stay));
}

export type Photo = Pick<typeof photos.$inferSelect, "id" | "typeId" | "alt" | "width" | "height">;

/** Without the picture itself, which /photos/<id> serves. */
export const listPhotos = (db: Reader, typeIds: string[]): Promise<Photo[]> =>
  db.select({ id: photos.id, typeId: photos.typeId, alt: photos.alt, width: photos.width, height: photos.height }).from(photos)
    .where(inArray(photos.typeId, typeIds)).orderBy(asc(photos.sort), asc(photos.id));

export const typesOnSale = (db: Reader) => db.select().from(roomTypes).where(onSale).orderBy(asc(roomTypes.sort), asc(roomTypes.name));

/** Every type on sale, with its photos and how many rooms are left for the stay. A hall is booked by the day, so it lists its free days. */
export async function availability(db: Reader, stay: Stay, now = new Date()) {
  const [types, all, list] = await Promise.all([typesOnSale(db), roomsOnSale(db), taken(db, stay, now)]);
  const pictures = types.length ? await listPhotos(db, types.map((t) => t.id)) : [];
  return types.map((type) => {
    const mine = all.filter((r) => r.typeId === type.id);
    const freeDays = type.hall ? daysOf(stay).filter((day) => mine.some((r) => isFree(list, r.id, oneDay(day)))) : [];
    const left = type.hall ? Math.min(1, freeDays.length) : mine.filter((r) => isFree(list, r.id, stay)).length;
    return { ...type, left, freeDays, photos: pictures.filter((p) => p.typeId === type.id) };
  });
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
