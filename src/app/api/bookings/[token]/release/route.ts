import { getDb } from "@/db";
import { openBooking } from "@/lib/access";
import { releaseHold } from "@/lib/bookings";
import { syncSoon } from "@/lib/channels";
import { fromAnotherSite } from "@/lib/request";

export async function POST(request: Request, { params }: RouteContext<"/api/bookings/[token]/release">) {
  if (fromAnotherSite(request)) return new Response(null, { status: 403 });
  const db = await getDb();
  const { token } = await params;
  if (!(await openBooking(db, token))) return new Response(null, { status: 404 });
  await releaseHold(db, token);
  syncSoon();
  return new Response(null, { status: 204 });
}
