import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { payments } from "@/db/schema";
import { confirmPayment, finishRefund, noteFailure } from "@/lib/bookings";
import { syncSoon } from "@/lib/channels";
import { deliver } from "@/lib/email";
import { webhookSignatureValid } from "@/lib/payments";
import { refundOf } from "@/lib/refunds";
import { readText } from "@/lib/request";

const ignored = () => Response.json({ ignored: true });

/** Razorpay calls this, sometimes twice or out of order. Any answer other than 2xx makes it try again later. */
export async function POST(request: Request) {
  const raw = await readText(request, 256 * 1024);
  if (raw === null) return Response.json({ error: "Too large" }, { status: 413 });
  if (!webhookSignatureValid(raw, request.headers.get("x-razorpay-signature") ?? "")) {
    return Response.json({ error: "Bad signature" }, { status: 400 });
  }
  const { event, payload } = JSON.parse(raw);
  const db = await getDb();

  if (event === "refund.processed" || event === "refund.failed") {
    const refund = payload?.refund?.entity;
    if (!refund?.payment_id) return ignored();
    const [payment] = await db.select().from(payments).where(eq(payments.paymentId, refund.payment_id));
    // A different amount was sent by hand in Razorpay's dashboard, so it isn't one of ours.
    if (!payment || refund.amount !== refundOf(payment)) return ignored();
    // An old failure must not undo a later refund that worked.
    if (event === "refund.failed" && payment.refundId && payment.refundId !== refund.id) return ignored();
    await finishRefund(db, payment.id, event === "refund.processed" ? { id: refund.id, done: true } : { id: refund.id, done: false, failed: true });
    await deliver(db, payment.bookingId);
    return Response.json({ ok: true });
  }

  const paid = payload?.payment?.entity;
  if (!paid?.order_id) return ignored();
  if (event === "payment.failed") {
    await noteFailure(db, paid.order_id, String(paid.error_description || "The payment didn't go through."));
    return Response.json({ ok: true });
  }
  if (event !== "payment.captured") return ignored();

  const [expected] = await db.select().from(payments).where(eq(payments.orderId, paid.order_id));
  if (!expected) return ignored();
  if (paid.amount !== expected.amountPaise || paid.currency !== "INR") {
    console.error(`Payment ${paid.id} doesn't match the amount of order ${expected.orderId}`);
    return ignored();
  }
  await confirmPayment(db, paid.order_id, paid.id);
  syncSoon();
  await deliver(db, expected.bookingId);
  return Response.json({ ok: true });
}
