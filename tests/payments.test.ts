import { createHmac } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { checkoutSignatureValid, ensureCaptured, paymentsReady, refundPayment, webhookSignatureValid } from "@/lib/payments";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const live = () => { vi.stubEnv("RAZORPAY_KEY_ID", "id"); vi.stubEnv("RAZORPAY_KEY_SECRET", "secret"); };
const hmac = (body: string, key: string) => createHmac("sha256", key).update(body).digest("hex");

test("nothing can be paid or verified without real keys", () => {
  expect(paymentsReady()).toBe(false);
  expect(checkoutSignatureValid("o", "p", hmac("o|p", ""))).toBe(false);
  live();
  expect(paymentsReady()).toBe(true);
  expect(checkoutSignatureValid("o", "p", hmac("o|p", "wrong"))).toBe(false);
  expect(checkoutSignatureValid("o", "p", hmac("o|p", "secret"))).toBe(true);
});

test("webhooks need the right signature, and a secret to be set", () => {
  expect(webhookSignatureValid("{}", hmac("{}", ""))).toBe(false);
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "hook");
  expect(webhookSignatureValid("{}", hmac("{}", "hook"))).toBe(true);
  expect(webhookSignatureValid("{ }", hmac("{}", "hook"))).toBe(false);
});

test("an authorised payment is captured; a wrong amount is refused", async () => {
  live();
  const payment = { id: "p", order_id: "o", amount: 500, currency: "INR", status: "authorized" };
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith("/capture") ? { ...payment, status: "captured" } : payment));
  vi.stubGlobal("fetch", fetcher);
  expect(await ensureCaptured("o", "p", 500)).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(await ensureCaptured("o", "p", 999)).toBe(false);
});

test("a refund sends only its part, with a key that stops it going twice", async () => {
  live();
  const calls: RequestInit[] = [];
  let status = "processed";
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => { calls.push(init); return Response.json({ id: "rf", status }); }));
  expect(await refundPayment("p", 45000, "key-1")).toEqual({ id: "rf", done: true, failed: false });
  expect(JSON.parse(calls[0].body as string)).toEqual({ amount: 45000, speed: "normal" });
  expect(calls[0].headers).toMatchObject({ "X-Refund-Idempotency": "key-1" });
  status = "failed";
  expect(await refundPayment("p", null, "key-2")).toEqual({ id: "rf", done: false, failed: true });
  expect(JSON.parse(calls[1].body as string)).toEqual({ speed: "normal" });
});
