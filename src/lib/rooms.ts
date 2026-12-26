import type { BookedRoom } from "@/db/schema";
import { formatDate } from "./dates";
import { plural } from "./format";
import { CHILD_UNDER } from "./hotel";

/** A booked room with the names people know it by. `number` is for staff only. */
export type RoomLine = BookedRoom & { number: string; name: string; slug: string; hall: boolean };

type Named = { name: string };
type People = Partial<Pick<BookedRoom, "adults" | "children" | "bedding" | "checkIn">> & { hall?: boolean };

/** "2 × Standard, Deluxe", for guests. */
export function roomNames(rooms: Named[]) {
  const counts = new Map<string, number>();
  for (const { name } of rooms) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)).join(", ");
}

type Numbered = Named & { number: string; hall: boolean };
/** "121 Standard", for staff. A hall goes by its name. */
export const roomLabel = (r: Numbered) => (r.hall ? r.name : `${r.number} ${r.name}`);
export const roomNumbers = (rooms: Numbered[]) => rooms.map(roomLabel).join(", ");

/** "room", "rooms", "hall" or "rooms and hall", with the verb that fits. */
export function placesIn(rooms: { hall: boolean }[]) {
  const beds = rooms.filter((r) => !r.hall).length;
  const what = [beds > 1 ? "rooms" : beds ? "room" : "", rooms.length > beds ? "hall" : ""].filter(Boolean).join(" and ");
  return { what, are: rooms.length > 1 ? "are" : "is" };
}

/** "2 adults, 1 child, extra bedding", or the day a hall is booked for. Empty when nothing was recorded. */
export const roomDetails = (r: People) =>
  r.hall ? (r.checkIn ? formatDate(r.checkIn) : "") : [
    r.adults && plural(r.adults, "adult"),
    r.children && (r.children === 1 ? "1 child" : `${r.children} children`),
    r.bedding && "extra bedding",
  ].filter(Boolean).join(", ");

/** "a night" for a room, "a day" for a hall. */
export const per = (type: { hall: boolean }) => (type.hall ? "a day" : "a night");

/** "Sleeps 2 adults and 1 child under 13". */
export const sleeps = (type: { adults: number; children: number }) =>
  `Sleeps ${plural(type.adults, "adult")}${type.children ? ` and ${type.children === 1 ? "1 child" : `${type.children} children`} under ${CHILD_UNDER}` : ""}`;

/** Bookings copied from the hotel's spreadsheet don't say how many people came. */
export const guestText = (guests: number) => (guests ? plural(guests, "guest") : "guests not recorded");

export const leftText = ({ left, hall }: { left: number; hall: boolean }) => (hall ? (left ? "Free" : "Already booked") : left ? `${plural(left, "room")} left` : "Sold out");
