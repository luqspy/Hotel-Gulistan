import { z } from "zod";
import { getDb } from "@/db";
import { addPayment, BookingError, createWebBooking, firstPayment, releaseHold } from "@/lib/bookings";
import { syncSoon } from "@/lib/channels";
import { browserBookings, rememberBooking } from "@/lib/customer";
import { stayProblem } from "@/lib/dates";
import { HOLD_MINUTES } from "@/lib/hotel";
import { createOrder, paymentsReady } from "@/lib/payments";
import { allow } from "@/lib/rate-limit";
import { fromAnotherSite, printable, readJson, RoomsInput } from "@/lib/request";
import { isPerson } from "@/lib/robot-check";

const Input = z.object({
  rooms: RoomsInput,
  checkIn: z.string(),
  checkOut: z.string(),
  guestName: z.string().transform(printable).pipe(z.string().trim().min(2, "Enter your full name.").max(100)),
  email: z.email("Enter a valid email address.").max(200),
  phone: z
    .string()
    .trim()
    .max(25)
    .regex(/^\+?[\d\s()-]+$/, "Enter a valid phone number.")
    .refine((v) => /^\d{8,15}$/.test(v.replace(/\D/g, "")), "Enter a valid phone number."),
  notes: z.string().transform(printable).pipe(z.string().trim().max(500)).optional(),
  plan: z.enum(["full", "advance"]),
  couponCode: z.string().max(30).optional(),
  expectedPaise: z.number().int(),
  robotAnswer: z.string().optional(),
});

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  if (fromAnotherSite(request)) return fail("Please book on our own website.", 403);
  if (!paymentsReady()) return fail("Online payment isn't available right now. Please call reception to book.", 503);

  const parsed = Input.safeParse(await readJson(request));
  if (!parsed.success) return fail(parsed.error.issues[0].message, 400);
  const problem = stayProblem(parsed.data.checkIn, parsed.data.checkOut);
  if (problem) return fail(problem, 400);

  const db = await getDb();
  const tooMany = "Too many attempts. Please wait a while or call reception.";
  if (!(await allow(db, "book", 8, 60))) return fail(tooMany, 429);
  if (!(await isPerson(parsed.data.robotAnswer))) return fail("We couldn't confirm that you're a person. Please try the check again, or call reception to book.", 403);
  // How many rooms one visitor can keep on hold at once, since a hold lasts 15 minutes.
  if (!(await allow(db, "hold", 10, HOLD_MINUTES, undefined, undefined, parsed.data.rooms.length))) return fail(tooMany, 429);

  // Unpaid holds count towards a coupon's total, so one visitor may keep only a couple of them.
  if (parsed.data.couponCode?.trim() && !(await allow(db, "hold-coupon", 2, HOLD_MINUTES))) return fail("Too many attempts with a coupon. Please wait 15 minutes or call reception.", 429);

  try {
    const booking = await createWebBooking(db, parsed.data, new Date(), await browserBookings(db));
    try {
      const first = firstPayment(booking);
      const orderId = await createOrder(first.amountPaise, booking.reference);
      await addPayment(db, booking.id, { ...first, orderId });
    } catch (error) {
      console.error("Could not start payment", error);
      await releaseHold(db, booking.token);
      return fail("We couldn't start the payment. You haven't been charged. Please try again.", 502);
    }
    await rememberBooking(db, booking);
    syncSoon();
    return Response.json({ token: booking.token }, { status: 201 });
  } catch (error) {
    if (error instanceof BookingError) return fail(error.message, 409);
    throw error;
  }
}
