import type { BookedRoom } from "@/db/schema";
import { plural } from "./format";
import { CHILD_UNDER } from "./hotel";

/** A booked room with the names people know it by. `number` is for staff only. */
export type RoomLine = BookedRoom & { number: string; name: string; slug: string };

type Named = { name: string };
type People = Partial<Pick<BookedRoom, "adults" | "children" | "bedding" | "dining">>;

/** "2 × Standard, Deluxe", for guests. */
export function roomNames(rooms: Named[]) {
  const counts = new Map<string, number>();
  for (const { name } of rooms) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)).join(", ");
}

/** "121 Standard, 127 Deluxe", for staff. */
export const roomNumbers = (rooms: (Named & { number: string })[]) => rooms.map((r) => `${r.number} ${r.name}`).join(", ");

/** "2 adults, 1 child, extra bedding, dining". Empty when nothing was recorded. */
export const roomDetails = (r: People) =>
  [
    r.adults && plural(r.adults, "adult"),
    r.children && (r.children === 1 ? "1 child" : `${r.children} children`),
    r.bedding && "extra bedding",
    r.dining && "dining",
  ].filter(Boolean).join(", ");

/** "Sleeps 2 adults and 1 child under 13". */
export const sleeps = (type: { adults: number; children: number }) =>
  `Sleeps ${plural(type.adults, "adult")}${type.children ? ` and ${type.children === 1 ? "1 child" : `${type.children} children`} under ${CHILD_UNDER}` : ""}`;

/** Bookings copied from the hotel's spreadsheet don't say how many people came. */
export const guestText = (guests: number) => (guests ? plural(guests, "guest") : "guests not recorded");

export const leftText = (left: number) => (left ? `${plural(left, "room")} left` : "Sold out");
