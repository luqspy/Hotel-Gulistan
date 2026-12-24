import type { Db } from "@/db";
import { findByToken } from "./bookings";
import { canOpen } from "./customer";

/** The booking at this address, or null if it doesn't exist or isn't this guest's. */
export async function openBooking(db: Db, token: string) {
  const found = await findByToken(db, token);
  return found && (await canOpen(db, found.booking)) ? found : null;
}
