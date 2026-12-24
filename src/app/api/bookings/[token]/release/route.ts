import { getDb } from "@/db";
import { openBooking } from "@/lib/access";
import { releaseHold } from "@/lib/bookings";

export async function POST(_: Request, { params }: RouteContext<"/api/bookings/[token]/release">) {
  const db = await getDb();
  const { token } = await params;
  if (!(await openBooking(db, token))) return new Response(null, { status: 404 });
  await releaseHold(db, token);
  return new Response(null, { status: 204 });
}
