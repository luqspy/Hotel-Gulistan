import type { Booking, Payment } from "@/db/schema";

export const methods: Record<Payment["method"], string> = { razorpay: "Razorpay", cash: "Cash", upi: "UPI", card: "Card", bank: "Bank transfer" };

type Money = { booking: Pick<Booking, "status" | "totalPaise">; payments: Pick<Payment, "status" | "amountPaise">[] };

/** One plain phrase for where the money stands, used on the site, in PDFs and in Excel. src/lib/desk.ts says the same in SQL. */
export function paymentStatus({ booking, payments }: Money) {
  const some = (...states: Payment["status"][]) => payments.some((p) => states.includes(p.status));
  if (booking.status === "confirmed") {
    const paid = payments.reduce((n, p) => (p.status === "paid" ? n + p.amountPaise : n), 0);
    if (!booking.totalPaise) return "Arranged with reception";
    return paid >= booking.totalPaise ? "Paid in full" : paid ? "Advance paid" : "Not paid";
  }
  if (some("refund_due", "refund_pending", "refund_failed")) return "Refund being processed";
  if (some("refunded")) return "Refunded";
  return some("paid") ? "Paid" : "Not paid";
}
