import { createHmac } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { checkoutSignatureValid, ensureCaptured, paymentMode, webhookSignatureValid } from "@/lib/payments";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const live = () => { vi.stubEnv("RAZORPAY_KEY_ID", "id"); vi.stubEnv("RAZORPAY_KEY_SECRET", "secret"); };
const hmac = (body: string, key: string) => createHmac("sha256", key).update(body).digest("hex");

test("test payments are impossible on a live server", () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(paymentMode()).toBe("off");
  expect(checkoutSignatureValid("o", "p", hmac("o|p", "local-demo-only"))).toBe(false);
  live();
  expect(paymentMode()).toBe("razorpay");
  expect(checkoutSignatureValid("o", "p", hmac("o|p", "local-demo-only"))).toBe(false);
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
