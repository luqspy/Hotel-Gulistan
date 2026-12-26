import { getDb } from "@/db";
import { channelsReady } from "@/lib/beds24";
import { syncChannels, syncSoon } from "@/lib/channels";

export const maxDuration = 120;

/**
 * Vercel opens this every ten minutes, and Beds24 calls it when a booking changes. Nothing they send is read: it is only a sign to go
 * and look. So it needs no password. A stranger can cause a look too, but only one at a time with a pause in between.
 */
async function look() {
  if (!channelsReady()) return Response.json({ ok: true });
  // Busy: a change may have come in after the running one had read the bookings, so look again when it is over.
  if ((await syncChannels(await getDb())) === "busy") syncSoon();
  return Response.json({ ok: true });
}

export const GET = look;
export const POST = look;
