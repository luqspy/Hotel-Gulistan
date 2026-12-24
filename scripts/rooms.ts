// Adds the hotel's rooms to the database: DATABASE_URL if it is set, otherwise the local one in .data/.
// A room number that is already there is left alone, so changes made at /staff/rooms are never undone.
// It also takes the three development samples off the website. Stop the site before running this locally.
import { inArray } from "drizzle-orm";
import { getDb } from "../src/db";
import { rooms } from "../src/db/schema";

const types = {
  SR: { name: "Standard Room", price: 1800 },
  D: { name: "Double Room", price: 2000 },
  FSUITE: { name: "Family Suite", price: 2200 },
  TB: { name: "Twin Bed Room", price: 2800 },
  DELUXE: { name: "Deluxe Room", price: 3000 },
};

const BATH = "Attached bathroom", HEATER = "Water heater", TV = "TV", KITCHEN = "Kitchen";
// Only what the photos show. Photos: the key in src/lib/rooms.ts is the room number in lower case.
const list: [type: keyof typeof types, serial: number, description: string, facilities: string[]][] = [
  ["SR", 1, "A white room with green trim, a sitting corner and its own small kitchen.", ["Double bed", KITCHEN, TV, BATH, HEATER]],
  ["SR", 2, "A lilac room with a carved wooden bed and a wide window.", ["Double bed"]],
  ["D", 1, "A pale green room with blue trim and an arched window.", ["Double bed", BATH, HEATER]],
  ["FSUITE", 1, "A large cream room with a tall wardrobe and plenty of floor space.", ["Double bed", "Wardrobe", BATH, HEATER]],
  ["FSUITE", 2, "A white room with green trim, two chairs and a low table.", ["Double bed", TV, BATH, HEATER]],
  ["TB", 1, "A cream room with two beds, one larger than the other, and an arched window.", ["Two beds", "Wardrobe", BATH, HEATER]],
  ["DELUXE", 1, "A lime green room with glazed double doors and its own kitchen.", ["Double bed", KITCHEN, TV, BATH, HEATER]],
  ["DELUXE", 2, "An apricot room with a carved wooden bed and a wide window.", ["Double bed", BATH, HEATER]],
  ["DELUXE", 3, "A lilac room with a carved wooden bed and an arched doorway.", ["Double bed", TV, BATH, HEATER]],
  ["DELUXE", 4, "An apricot room with a carved wooden bed and an arched doorway.", ["Double bed", TV, BATH, HEATER]],
];

async function main() {
  // Two programs opening the local database at once can damage it.
  if (!process.env.DATABASE_URL && (await fetch("http://localhost:3000").then(() => true, () => false))) throw new Error("Stop the site on port 3000 first");
  const db = await getDb();
  const added = await db.insert(rooms).values(list.map(([type, serial, description, facilities], i) => ({
    number: `${type}-${serial}`, name: types[type].name, pricePaise: types[type].price * 100, maxGuests: 2,
    description, facilities, photoSet: `${type}-${serial}`.toLowerCase(), sort: (i + 1) * 10,
  }))).onConflictDoNothing({ target: rooms.number }).returning({ number: rooms.number });
  const hidden = await db.update(rooms).set({ active: false })
    .where(inArray(rooms.name, ["Deluxe Balcony Room (sample)", "Heritage Comfort Room (sample)", "Heritage Standard Room (sample)"])).returning({ number: rooms.number });
  console.log(`Added: ${added.map((r) => r.number).join(", ") || "none, all were there already"}`);
  if (hidden.length) console.log(`Samples off the website: ${hidden.map((r) => r.number).join(", ")}`);
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
