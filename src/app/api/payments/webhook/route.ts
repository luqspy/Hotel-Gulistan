import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { bookings } from "@/db/schema";
import { confirmPayment } from "@/lib/bookings";
import { deliver } from "@/lib/email";
import { webhookSignatureValid } from "@/lib/payments";

/** Razorpay calls this. Any answer other than 2xx makes it try again later. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!webhookSignatureValid(raw, request.headers.get("x-razorpay-signature") ?? "")) {
    return Response.json({ error: "Bad signature" }, { status: 400 });
  }
  const event = JSON.parse(raw);
  const payment = event?.payload?.payment?.entity;
  if (event?.event !== "payment.captured" || !payment?.order_id) return Response.json({ ignored: true });

  const db = await getDb();
  const [booking] = await db.select().from(bookings).where(eq(bookings.orderId, payment.order_id));
  if (!booking) return Response.json({ ignored: true });
  if (payment.amount !== booking.totalPaise || payment.currency !== "INR") {
    console.error(`Payment ${payment.id} doesn't match the total of ${booking.reference}`);
    return Response.json({ ignored: true });
  }
  await confirmPayment(db, payment.order_id, payment.id);
  await deliver(db, booking.id);
  return Response.json({ ok: true });
}
