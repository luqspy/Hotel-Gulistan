import type { Db } from "./index";
import { rooms, roomTypes } from "./schema";

/** Sample rooms for development and tests, so there is something to book. The live database never gets these. */
export async function seedSamples(db: Db) {
  if ((await db.select({ id: rooms.id }).from(rooms).limit(1)).length) return;
  const types = await db.insert(roomTypes).values([
    {
      slug: "sample-deluxe", name: "Sample Deluxe", pricePaise: 300000, adults: 2, children: 1, sort: 1, beds: "One double bed",
      description: "A balcony to yourself and your own mini kitchen.", facilities: ["Private balcony", "Mini kitchen", "Attached bathroom"],
    },
    {
      slug: "sample-suite", name: "Sample Suite", pricePaise: 220000, adults: 2, children: 1, bedding: true, sort: 2, beds: "One double bed",
      description: "A first-floor room, up and away from the lane.", facilities: ["First floor", "Attached bathroom"],
    },
    {
      slug: "sample-standard", name: "Sample Standard", pricePaise: 180000, adults: 2, children: 1, sort: 3, beds: "One double bed",
      description: "The simple, good-value choice when you plan to be out all day.", facilities: ["Ground floor", "Attached bathroom"],
    },
    { slug: "sample-hall", name: "Sample Dining Hall", pricePaise: 120000, adults: 1, hall: true, sort: 4, description: "The whole hall for your group.", facilities: [] },
  ]).returning();
  await db.insert(rooms).values(types.map((t, i) => ({ number: `S${i + 1}`, typeId: t.id, sort: i + 1 })));
}
