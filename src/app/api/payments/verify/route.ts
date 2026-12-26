import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { payments } from "@/db/schema";
import { confirmPayment } from "@/lib/bookings";
import { syncSoon } from "@/lib/channels";
import { deliver } from "@/lib/email";
import { checkoutSignatureValid, ensureCaptured } from "@/lib/payments";
import { readJson } from "@/lib/request";

const Input = z.object({
  razorpay_order_id: z.string().max(100),
  razorpay_payment_id: z.string().max(100),
  razorpay_signature: z.string().max(200),
});

/** The browser calls this right after checkout. The webhook covers guests who close the page first. */
export async function POST(request: Request) {
  const parsed = Input.safeParse(await readJson(request));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = parsed.data;
  if (!checkoutSignatureValid(orderId, paymentId, signature)) {
    return Response.json({ error: "Payment could not be verified" }, { status: 400 });
  }

  const db = await getDb();
  const [expected] = await db.select().from(payments).where(eq(payments.orderId, orderId));
  if (!expected) return Response.json({ error: "Booking not found" }, { status: 404 });
  if (!(await ensureCaptured(orderId, paymentId, expected.amountPaise))) {
    return Response.json({ error: "Payment is still being processed" }, { status: 202 });
  }
  const updated = await confirmPayment(db, orderId, paymentId);
  syncSoon();
  await deliver(db, expected.bookingId);
  return Response.json({ status: updated?.status });
}
