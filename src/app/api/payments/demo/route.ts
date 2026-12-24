import { randomBytes } from "node:crypto";
import { paymentMode, signCheckout } from "@/lib/payments";

/** Development only: stands in for Razorpay's checkout window, answering in the same shape. */
export async function POST(request: Request) {
  if (paymentMode() !== "demo") return new Response(null, { status: 404 });
  const { orderId } = await request.json();
  const paymentId = `pay_demo_${randomBytes(8).toString("hex")}`;
  return Response.json({
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signCheckout(orderId, paymentId),
  });
}
