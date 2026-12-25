import { getDb } from "@/db";
import { openBooking } from "@/lib/access";
import { addPayment } from "@/lib/bookings";
import { createOrder, paymentsReady } from "@/lib/payments";
import { allow } from "@/lib/rate-limit";
import { fromAnotherSite } from "@/lib/request";

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** Opens an order for whatever is left to pay. The amount comes from our records, never from the browser. */
export async function POST(request: Request, { params }: RouteContext<"/api/bookings/[token]/balance">) {
  if (!paymentsReady()) return fail("Online payment isn't available right now. Please call reception.", 503);
  if (fromAnotherSite(request)) return new Response(null, { status: 403 });
  const db = await getDb();
  const found = await openBooking(db, (await params).token);
  if (!found) return fail("Booking not found.", 404);
  const { booking, balancePaise, payments } = found;
  if (booking.status !== "confirmed" || balancePaise <= 0) return fail("There is nothing left to pay on this booking.", 409);

  // Trying again reuses the same order, so one balance can't easily be paid twice.
  const open = payments.find((p) => p.kind === "balance" && p.status === "created" && p.amountPaise === balancePaise);
  if (open) return Response.json({ orderId: open.orderId, amountPaise: balancePaise });

  if (!(await allow(db, "balance", 10, 60))) return fail("Too many attempts. Please wait a while or call reception.", 429);
  try {
    const orderId = await createOrder(balancePaise, booking.reference);
    await addPayment(db, booking.id, { kind: "balance", amountPaise: balancePaise, orderId });
    return Response.json({ orderId, amountPaise: balancePaise });
  } catch (error) {
    console.error("Could not start balance payment", error);
    return fail("We couldn't start the payment. You haven't been charged. Please try again.", 502);
  }
}
