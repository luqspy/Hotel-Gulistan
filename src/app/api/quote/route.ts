import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { rooms } from "@/db/schema";
import { BookingError, quote } from "@/lib/bookings";
import { stayProblem } from "@/lib/dates";
import { allow } from "@/lib/rate-limit";
import { fromAnotherSite, readJson } from "@/lib/request";

const Input = z.object({ roomId: z.uuid(), checkIn: z.string(), checkOut: z.string(), couponCode: z.string().trim().min(1, "Enter a coupon code.").max(30) });

/** Checks a coupon and shows the new price. Limited, so codes can't be guessed in bulk. */
export async function POST(request: Request) {
  if (fromAnotherSite(request)) return Response.json({ error: "Please use our own website." }, { status: 403 });
  const parsed = Input.safeParse(await readJson(request));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { roomId, couponCode, ...stay } = parsed.data;
  const problem = stayProblem(stay.checkIn, stay.checkOut);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const db = await getDb();
  if (!(await allow(db, "coupon", 15, 15))) return Response.json({ error: "Too many tries. Please wait 15 minutes." }, { status: 429 });
  const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId));
  if (!room) return Response.json({ error: "That room doesn't exist." }, { status: 404 });
  try {
    return Response.json(await quote(db, room, stay, couponCode));
  } catch (error) {
    if (error instanceof BookingError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
}
