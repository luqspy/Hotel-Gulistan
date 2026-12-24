import type { Db } from "./index";
import { rooms } from "./schema";

/**
 * Sample rooms for development and tests, so there is something to book. The live database
 * never gets these: staff add the real rooms at /staff/rooms.
 */
export async function seedSamples(db: Db) {
  if ((await db.select({ id: rooms.id }).from(rooms).limit(1)).length) return;
  await db.insert(rooms).values([
    {
      number: "S1", name: "Deluxe Balcony Room (sample)", pricePaise: 300000, maxGuests: 2, photoSet: "lime", sort: 1,
      description: "A balcony to yourself, your own mini kitchen, and breakfast in the price.",
      facilities: ["Private balcony", "Mini kitchen", "Breakfast included", "Attached bathroom"],
    },
    {
      number: "S2", name: "Heritage Comfort Room (sample)", pricePaise: 220000, maxGuests: 2, photoSet: "violet", sort: 2,
      description: "A first-floor room, up and away from the lane.",
      facilities: ["First floor", "Double bed", "Attached bathroom"],
    },
    {
      number: "S3", name: "Heritage Standard Room (sample)", pricePaise: 180000, maxGuests: 2, photoSet: "mint", sort: 3,
      description: "The simple, good-value choice when you plan to be out all day.",
      facilities: ["Ground floor", "Double bed", "Attached bathroom"],
    },
  ]);
}
