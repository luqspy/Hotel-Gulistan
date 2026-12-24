import { getDb } from "@/db";
import { releaseHold } from "@/lib/bookings";

export async function POST(_: Request, { params }: RouteContext<"/api/bookings/[token]/release">) {
  await releaseHold(await getDb(), (await params).token);
  return new Response(null, { status: 204 });
}
