import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.razorpay.com/v1";

/** Without keys nothing can be paid, and the site says so. There is no pretend payment. */
export const paymentsReady = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

/** Razorpay's own test mode, which its keys decide. No real money moves. */
export const testKeys = () => (process.env.RAZORPAY_KEY_ID ?? "").startsWith("rzp_test_");

const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("hex");

function matches(expected: string, given: string) {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function razorpay<T>(path: string, body?: object, headers?: Record<string, string>): Promise<T> {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const response = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json", ...headers },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Razorpay ${path} answered ${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}

export async function createOrder(amountPaise: number, reference: string) {
  const order = await razorpay<{ id: string }>("/orders", {
    amount: amountPaise, currency: "INR", receipt: reference, notes: { reference },
  });
  return order.id;
}

export const checkoutSignatureValid = (orderId: string, paymentId: string, signature: string) =>
  paymentsReady() && matches(sign(`${orderId}|${paymentId}`, process.env.RAZORPAY_KEY_SECRET!), signature);

export function webhookSignatureValid(rawBody: string, signature: string) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  return Boolean(secret) && matches(sign(rawBody, secret!), signature);
}

type Payment = { id: string; order_id: string; amount: number; currency: string; status: string };

/** Makes sure the money has really been taken, capturing it if the bank only authorised it. */
export async function ensureCaptured(orderId: string, paymentId: string, amountPaise: number) {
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

/**
 * Sends back all of a payment, or the part given. Some banks take a while: then done is false.
 * Razorpay treats requests with the same key as one refund, so trying again after a lost answer can't pay twice.
 */
export async function refundPayment(paymentId: string, partPaise: number | null, key: string) {
  const refund = await razorpay<{ id: string; status: string }>(`/payments/${encodeURIComponent(paymentId)}/refund`, { ...(partPaise ? { amount: partPaise } : {}), speed: "normal" }, { "X-Refund-Idempotency": key });
  return { id: refund.id, done: refund.status === "processed", failed: refund.status === "failed" };
}
