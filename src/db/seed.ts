import type { Db } from "./index";
import { roomTypes } from "./schema";

/** First-run values only. After that, staff change them at /staff/rooms. */
export async function seed(db: Db) {
  await db
    .insert(roomTypes)
    .values([
      { id: "deluxe-balcony", name: "Deluxe Balcony Room", pricePaise: 300000, inventory: 1, maxGuests: 2, sort: 1 },
      { id: "heritage-comfort", name: "Heritage Comfort Room", pricePaise: 220000, inventory: 1, maxGuests: 2, sort: 2 },
      { id: "heritage-standard", name: "Heritage Standard Room", pricePaise: 180000, inventory: 1, maxGuests: 2, sort: 3 },
    ])
    .onConflictDoNothing();
}
