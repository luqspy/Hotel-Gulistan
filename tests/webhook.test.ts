import { createHmac } from "node:crypto";
import { beforeAll, expect, test, vi } from "vitest";
import { POST } from "@/app/api/payments/webhook/route";
import { openLocal, type Db } from "@/db";
import { roomTypes } from "@/db/schema";
import { addPayment, cancelBooking, claimRefund, createWebBooking, findByToken, finishRefund } from "@/lib/bookings";

// Sending is tested elsewhere; here it would write files to .data/outbox.
vi.mock("@/lib/email", async (original) => ({ ...(await original<object>()), deliver: vi.fn() }));

let db: Db;
let token: string;

beforeAll(async () => {
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "hook");
  vi.stubEnv("HOTEL_EMAIL", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = await openLocal();
  (globalThis as unknown as { gulistanDb: Promise<Db> }).gulistanDb = Promise.resolve(db);
  const [room] = await db.select().from(roomTypes).orderBy(roomTypes.sort).limit(1);
  const booking = await createWebBooking(db, {
    rooms: [{ typeId: room.id, adults: 1, children: 0, bedding: false, dining: false }], checkIn: "2027-03-10", checkOut: "2027-03-11", guestName: "Webhook test",
    email: "guest@example.com", plan: "advance", expectedPaise: room.pricePaise,
  });
  token = booking.token;
  for (const [orderId, kind, amountPaise] of [["adv", "advance", 90000], ["bal", "balance", 210000]] as const) {
    await addPayment(db, booking.id, { orderId, kind, amountPaise });
  }
});

const send = (event: string, payload: object, secret = "hook") => {
  const body = JSON.stringify({ event, payload });
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  return POST(new Request("http://localhost/api/payments/webhook", { method: "POST", body, headers: { "x-razorpay-signature": signature } }));
};
const call = (order_id: string, amount: number, { event = "payment.captured", secret = "hook" } = {}) =>
  send(event, { payment: { entity: { id: `pay_${order_id}`, order_id, amount, currency: "INR", error_description: "Card declined" } } }, secret);
const state = async () => {
  const found = (await findByToken(db, token))!;
  return [found.booking.status, found.paidPaise, found.balancePaise];
};

test("only a genuine, exact payment moves a booking on, and repeats change nothing", async () => {
  expect((await call("adv", 90000, { secret: "forged" })).status).toBe(400);
  await call("adv", 100);
  await call("adv", 90000, { event: "payment.failed" });
  await call("unknown", 90000);
  expect(await state()).toEqual(["held", 0, 300000]);
  expect((await findByToken(db, token))!.payments[0].failure).toBe("Card declined");

  await call("adv", 90000);
  await call("adv", 90000);
  expect(await state()).toEqual(["confirmed", 90000, 210000]);

  await call("bal", 90000); // the advance amount against the balance order
  expect(await state()).toEqual(["confirmed", 90000, 210000]);
  await call("bal", 210000);
  await call("bal", 210000);
  expect(await state()).toEqual(["confirmed", 300000, 0]);
}, 20000);

test("refund news from Razorpay is recorded, whatever order it comes in", async () => {
  const { booking } = (await findByToken(db, token))!;
  const [first, second] = await cancelBooking(db, booking.id, 50);
  const news = (event: string, payment_id: string, id: string, amount: number) => send(event, { refund: { entity: { id, payment_id, amount } } });
  const statusOf = async (id: string) => (await findByToken(db, token))!.payments.find((p) => p.id === id)!.status;

  await claimRefund(db, first.id);
  await finishRefund(db, first.id, { id: "rf1", done: false }); // the bank is still working on it
  expect(await statusOf(first.id)).toBe("refund_pending");
  await news("refund.processed", first.paymentId!, "rf1", 100); // a part refund made by hand
  expect(await statusOf(first.id)).toBe("refund_pending");
  await news("refund.processed", first.paymentId!, "rf1", first.amountPaise); // more than we sent back
  expect(await statusOf(first.id)).toBe("refund_pending");
  await news("refund.processed", first.paymentId!, "rf1", first.refundPaise!);
  expect(await statusOf(first.id)).toBe("refunded");

  await claimRefund(db, second.id);
  await finishRefund(db, second.id, { id: "rf2", done: true });
  await news("refund.failed", second.paymentId!, "older", second.refundPaise!);
  expect(await statusOf(second.id)).toBe("refunded");
  await news("refund.failed", second.paymentId!, "rf2", second.refundPaise!);
  expect(await statusOf(second.id)).toBe("refund_failed"); // back on the staff list to retry
});
