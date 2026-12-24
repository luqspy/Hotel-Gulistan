import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { localMode } from "./env";

const API = "https://api.razorpay.com/v1";

export type PaymentMode = "razorpay" | "demo" | "off";

export function paymentMode(): PaymentMode {
  if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) return "razorpay";
  return localMode() ? "demo" : "off";
}

const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("hex");

function matches(expected: string, given: string) {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function razorpay<T>(path: string, body?: object): Promise<T> {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const response = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Razorpay ${path} answered ${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}

export async function createOrder(amountPaise: number, reference: string) {
  if (paymentMode() === "demo") return `order_demo_${randomBytes(8).toString("hex")}`;
  const order = await razorpay<{ id: string }>("/orders", {
    amount: amountPaise, currency: "INR", receipt: reference, notes: { reference },
  });
  return order.id;
}

const checkoutSecret = () => (paymentMode() === "demo" ? "local-demo-only" : process.env.RAZORPAY_KEY_SECRET!);

export const signCheckout = (orderId: string, paymentId: string) => sign(`${orderId}|${paymentId}`, checkoutSecret());

export const checkoutSignatureValid = (orderId: string, paymentId: string, signature: string) =>
  paymentMode() !== "off" && matches(signCheckout(orderId, paymentId), signature);

export function webhookSignatureValid(rawBody: string, signature: string) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  return Boolean(secret) && matches(sign(rawBody, secret!), signature);
}

type Payment = { id: string; order_id: string; amount: number; currency: string; status: string };

/** Makes sure the money has really been taken, capturing it if the bank only authorised it. */
export async function ensureCaptured(orderId: string, paymentId: string, amountPaise: number) {
  if (paymentMode() === "demo") return true;
  const path = `/payments/${encodeURIComponent(paymentId)}`;
  let payment = await razorpay<Payment>(path);
  if (payment.order_id !== orderId || payment.amount !== amountPaise || payment.currency !== "INR") return false;
  if (payment.status === "authorized") {
    try {
      payment = await razorpay<Payment>(`${path}/capture`, { amount: amountPaise, currency: "INR" });
    } catch {
      payment = await razorpay<Payment>(path); // Auto-capture may have got there first.
    }
  }
  return payment.status === "captured";
}

/** Full refund. Razorpay rejects a second full refund of the same payment. */
export async function refundPayment(paymentId: string, provider: string | null) {
  if (provider === "demo") return { id: `rfnd_demo_${randomBytes(6).toString("hex")}` };
  return razorpay<{ id: string }>(`/payments/${encodeURIComponent(paymentId)}/refund`, { speed: "normal" });
}
