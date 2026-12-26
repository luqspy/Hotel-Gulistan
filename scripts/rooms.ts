// Sets up the hotel's room types, halls, rooms and photos in DATABASE_URL if it is set, otherwise in the local database in .data/.
// Safe to run again: a type or room that is already there is left alone, so changes made at /staff/rooms are never undone.
// Rooms from before there were types are taken away. Stop the site before running this locally.
import { readFile } from "node:fs/promises";
import { and, eq, like, notInArray } from "drizzle-orm";
import { getDb } from "../src/db";
import { bookedRooms, photos, rooms, roomTypes, type RoomType } from "../src/db/schema";
import { webPhoto } from "../src/lib/photo";

const BATH = "Attached bathroom", HEATER = "Water heater";
const VARIES = "Colours and layout differ a little from room to room.";

type Setup = Pick<RoomType, "slug" | "name" | "pricePaise" | "adults" | "children" | "bedding" | "hall" | "beds" | "facilities" | "description"> & { rooms: string[]; photos: [file: string, alt: string][] };
const types: Setup[] = [
  {
    slug: "standard", name: "Standard", pricePaise: 1800_00, adults: 2, children: 1, bedding: false, hall: false, beds: "One double bed", facilities: [BATH, HEATER],
    description: `A simple, comfortable room for two. ${VARIES}`,
    rooms: ["120", "121", "122", "123", "124", "128", "129", "130", "131", "132"],
    photos: [
      ["1_sr", "White room with green trim, a green carpet, a wooden bed and a wall-mounted TV"],
      ["1_d", "Pale green room with blue trim, a double bed and an arched window"],
      ["2_sr", "Lilac room with a carved wooden bed beside a wide window"],
      ["1_sr_b", "A bathroom with grey patterned tiles, a washbasin and a water heater"],
      ["1_d_b", "A bathroom with a blue washbasin, a shower, a window and a water heater"],
    ],
  },
  {
    slug: "deluxe", name: "Deluxe", pricePaise: 2200_00, adults: 2, children: 1, bedding: false, hall: false, beds: "One double bed", facilities: ["TV", BATH, HEATER],
    description: `A roomier double with a carved wooden bed, two chairs and a low table. ${VARIES}`,
    rooms: ["150", "151", "152", "153", "154", "155", "156"],
    photos: [
      ["3_deluxe", "Lilac room with a carved wooden bed, two chairs, a low table and a wall-mounted TV"],
      ["4_deluxe", "Peach room with a carved wooden bed, an archway and a wall-mounted TV"],
      ["3_deluxe_b", "A bathroom with cream and brown tiles, a washbasin, a window and a water heater"],
      ["4_deluxe_b", "A bathroom with stone-effect tiles, a washbasin and a water heater"],
    ],
  },
  {
    slug: "luxury-balcony", name: "Luxury Room with Balcony", pricePaise: 3000_00, adults: 2, children: 1, bedding: false, hall: false, beds: "One double bed", facilities: ["Balcony", BATH, HEATER],
    description: `Our best rooms, with a balcony, carved wooden beds and plenty of daylight. ${VARIES}`,
    rooms: ["126", "127"],
    photos: [
      ["1_deluxe", "Lime green room with a carved wooden bed and glazed double doors"],
      ["2_deluxe", "Apricot room with a carved wooden bed and a wide window"],
      ["1_deluxe_k", "A small kitchen with a sink and a long black counter"],
      ["1_deluxe_b", "A bathroom with dark blue and white tiles, a shower and a water heater"],
      ["2_deluxe_b", "A bathroom with teal tiles, a washbasin, a window and a water heater"],
    ],
  },
  {
    slug: "triple-bed", name: "Triple Bed", pricePaise: 2500_00, adults: 3, children: 2, bedding: true, hall: false, beds: "One double bed and one single bed", facilities: ["Wardrobe", BATH, HEATER],
    description: "Two beds in one room, for three friends or a family with children.",
    rooms: ["125"],
    photos: [
      ["1_tb", "Cream room with two beds, a dark wardrobe and an arched window"],
      ["1_tb_photo_2", "The entrance to the room, looking past both beds to the window"],
      ["1_tb_b", "The room's bathroom, with a shower, a washbasin and a water heater"],
    ],
  },
  {
    slug: "dining-hall", name: "Dining Hall", pricePaise: 1200_00, adults: 1, children: 0, bedding: false, hall: true, beds: "", facilities: [],
    description: "The whole hall for your group, for one day. Only one booking a day, so nobody shares it with you.",
    rooms: ["HALL"],
    photos: [
      ["hall", "Long wood-panelled hall with a patterned wooden ceiling, red and cream carpets and garden windows"],
      ["hall_k", "The kitchen, with fitted wooden cupboards, a black counter, a sink and a gas hob"],
      ["hall_k2", "The kitchen from the other side, with a fridge, a row of windows and a carpeted floor"],
    ],
  },
];

async function main() {
  // Two programs opening the local database at once can damage it.
  if (!process.env.DATABASE_URL && (await fetch("http://localhost:3000").then(() => true, () => false))) throw new Error("Stop the site on port 3000 first");
  const pictures = new Map(await Promise.all(types.flatMap((t) => t.photos).map(async ([file]) => [file, await webPhoto(await readFile(`src/assets/rooms/${file}.jpg`))] as const)));
  const db = await getDb();
  await db.transaction(async (tx) => {
    for (const [i, { rooms: numbers, photos: list, ...values }] of types.entries()) {
      const [type] = await tx.insert(roomTypes).values({ ...values, sort: (i + 1) * 10 }).onConflictDoNothing({ target: roomTypes.slug }).returning();
      if (!type) { console.log(`${values.name}: already there, left alone`); continue; }
      const added = await tx.insert(rooms).values(numbers.map((number, n) => ({ number, typeId: type.id, sort: Number(number) || n }))).onConflictDoNothing({ target: rooms.number }).returning();
      for (const [n, [file, alt]] of list.entries()) await tx.insert(photos).values({ ...pictures.get(file)!, typeId: type.id, alt, sort: n + 1 });
      console.log(`${values.name}: ${added.map((r) => r.number).join(", ")}, ${list.length} photos`);
    }
    // Older rooms: delete the ones nobody ever booked, and keep the rest out of sight for the record.
    for (const type of await tx.select().from(roomTypes).where(and(like(roomTypes.slug, "old-%"), eq(roomTypes.removed, false)))) {
      const gone = await tx.delete(rooms).where(and(eq(rooms.typeId, type.id), notInArray(rooms.id, tx.select({ id: bookedRooms.roomId }).from(bookedRooms)))).returning();
      const kept = await tx.update(rooms).set({ removed: true, active: false }).where(eq(rooms.typeId, type.id)).returning();
      if (kept.length) await tx.update(roomTypes).set({ removed: true, active: false }).where(eq(roomTypes.id, type.id));
      else await tx.delete(roomTypes).where(eq(roomTypes.id, type.id));
      console.log(`Old ${type.name}: ${gone.length} deleted, ${kept.length} hidden because of old bookings`);
    }
  });
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
