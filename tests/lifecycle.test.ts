import { createHmac } from "node:crypto";
import { beforeAll, expect, test, vi } from "vitest";
import { openLocal, type Db } from "@/db";
import { roomTypes } from "@/db/schema";
import { addDays, today } from "@/lib/dates";
import { signInCustomer } from "@/lib/customer";
import { findByToken } from "@/lib/bookings";
import { POST as book } from "@/app/api/bookings/route";
import { POST as payBalance } from "@/app/api/bookings/[token]/balance/route";
import { POST as release } from "@/app/api/bookings/[token]/release/route";
import { POST as verify } from "@/app/api/payments/verify/route";
import { GET as download } from "@/app/booking/[token]/[document]/route";

// Each visitor is a cookie jar. Only Razorpay's and Resend's servers are imitated.
type Jar = Map<string, string>;
const browser = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name)! } : undefined),
    getAll: () => [...browser.jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void browser.jar.set(name, value),
    delete: (name: string) => void browser.jar.delete(name),
  }),
}));

let db: Db;
const orders = new Map<string, number>();
const sent: { to: string; subject: string; attachments?: { filename: string; content: string }[] }[] = [];

beforeAll(async () => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_x");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "secret");
  vi.stubEnv("RESEND_API_KEY", "re_x");
  vi.stubEnv("EMAIL_FROM", "Hotel <hotel@example.com>");
  vi.stubEnv("HOTEL_EMAIL", "reception@example.com");
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.includes("resend.com")) { sent.push(body); return Response.json({ id: "email" }); }
    if (url.endsWith("/siteverify")) {
      if (body.response === "outage") throw new TypeError("fetch failed");
      return Response.json(body.secret === "robot-secret" && body.response === "person" ? { success: true } : { success: false, "error-codes": ["invalid-input-response"] });
    }
    if (url.endsWith("/orders")) { const id = `order_${orders.size + 1}`; orders.set(id, body.amount); return Response.json({ id }); }
    const order = /\/payments\/pay_(order_\d+)$/.exec(url)![1];
    return Response.json({ id: `pay_${order}`, order_id: order, amount: orders.get(order), currency: "INR", status: "captured" });
  });
  db = await openLocal();
  (globalThis as unknown as { gulistanDb: Promise<Db> }).gulistanDb = Promise.resolve(db);
});

const post = (body: object) => new Request("http://localhost", { method: "POST", body: JSON.stringify(body) });
const at = (token: string) => ({ params: Promise.resolve({ token }) });
const as = (jar: Jar) => { browser.jar = jar; };
const pay = (order: string, secret = "secret") => {
  const payment = `pay_${order}`;
  return verify(post({ razorpay_order_id: order, razorpay_payment_id: payment, razorpay_signature: createHmac("sha256", secret).update(`${order}|${payment}`).digest("hex") }));
};
const get = (token: string, document: string) => download(new Request("http://localhost"), { params: Promise.resolve({ token, document }) });

test("reserve, pay the advance, get PDFs, pay the balance; nobody else can look", async () => {
  const guest: Jar = new Map();
  const stranger: Jar = new Map();
  as(guest);
  const [room] = await db.select().from(roomTypes).orderBy(roomTypes.sort).limit(1);
  const checkIn = addDays(today(), 30);
  const made = await book(post({
    rooms: [{ typeId: room.id, adults: 2, children: 0, bedding: false, dining: false }], checkIn, checkOut: addDays(checkIn, 1), guestName: "Asha Bhat", email: "Asha@Example.com",
    phone: "9999999999", plan: "advance", expectedPaise: room.pricePaise,
  }));
  expect(made.status).toBe(201);
  const { token } = await made.json();

  // Before payment there is nothing to download, and a forged payment changes nothing.
  expect((await get(token, "confirmation.pdf")).status).toBe(404);
  expect((await pay("order_1", "forged")).status).toBe(400);
  expect((await findByToken(db, token))!.booking.status).toBe("held");

  expect((await pay("order_1")).status).toBe(200);
  expect(sent.map((m) => m.to).sort()).toEqual(["asha@example.com", "reception@example.com"]);
  const files = sent.find((m) => m.to === "asha@example.com")!.attachments!;
  expect(files.map((f) => f.filename.replace(/^GUL-\w+-/, ""))).toEqual(["confirmation.pdf", "receipt.pdf"]);
  for (const f of files) expect(Buffer.from(f.content, "base64").subarray(0, 5).toString()).toBe("%PDF-");

  const pdf = await get(token, "confirmation.pdf");
  expect([pdf.status, pdf.headers.get("Content-Type"), pdf.headers.get("Cache-Control")]).toEqual([200, "application/pdf", "private, no-store"]);
  expect((await get(token, "receipt-1.pdf")).status).toBe(200);
  expect((await get(token, "receipt-2.pdf")).status).toBe(404);
  expect((await get(token, "..%2fsecret")).status).toBe(404);

  // A stranger with the address, and another signed-in guest, are both refused.
  as(stranger);
  for (const who of ["signed out", "signed in"]) {
    if (who === "signed in") {
      const { customers } = await import("@/db/schema");
      const [other] = await db.insert(customers).values({ email: "other@example.com" }).returning();
      await signInCustomer(db, other);
    }
    expect((await get(token, "confirmation.pdf")).status).toBe(404);
    expect((await payBalance(post({}), at(token))).status).toBe(404);
    expect((await release(post({}), at(token))).status).toBe(404);
  }

  as(guest);
  const balance = await (await payBalance(post({}), at(token))).json();
  expect(balance.amountPaise).toBe(room.pricePaise * 0.7);
  expect(await (await payBalance(post({}), at(token))).json()).toEqual(balance); // the same order again
  await pay(balance.orderId);
  await pay(balance.orderId);
  expect((await findByToken(db, token))!.balancePaise).toBe(0);
  expect((await payBalance(post({}), at(token))).status).toBe(409);
  expect((await get(token, "receipt-2.pdf")).status).toBe(200);
  expect(sent.filter((m) => m.to === "asha@example.com" && m.subject.startsWith("Your stay is fully paid"))).toHaveLength(1);
});

test("a program can't hold a room, and a fault at Cloudflare doesn't stop guests", async () => {
  as(new Map());
  vi.stubEnv("TURNSTILE_SITE_KEY", "robot-site");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "robot-secret");
  const [room] = await db.select().from(roomTypes).orderBy(roomTypes.sort).limit(1);
  const before = orders.size;
  const attempt = (days: number, robotAnswer?: string) => book(post({
    rooms: [{ typeId: room.id, adults: 1, children: 0, bedding: false, dining: false }], checkIn: addDays(today(), days), checkOut: addDays(today(), days + 1), guestName: "Asha Bhat", email: "asha@example.com",
    phone: "9999999999", plan: "advance", expectedPaise: room.pricePaise, robotAnswer,
  }));
  for (const answer of [undefined, "made up", "x".repeat(3000)]) expect((await attempt(50, answer)).status).toBe(403);
  expect(orders.size).toBe(before);
  expect((await attempt(50, "person")).status).toBe(201); // the refused tries held nothing
  expect((await attempt(52, "outage")).status).toBe(201);
  vi.stubEnv("TURNSTILE_SITE_KEY", "");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "");
});

test("with no keys, no booking is made", async () => {
  vi.stubEnv("RAZORPAY_KEY_SECRET", "");
  expect((await book(post({}))).status).toBe(503);
});
