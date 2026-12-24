import type { Booking, Payment } from "@/db/schema";

type Money = { booking: Pick<Booking, "status" | "totalPaise" | "source">; payments: Pick<Payment, "status" | "amountPaise">[] };

/** One plain phrase for where the money stands, used on the site, in emails and in PDFs. */
export function paymentStatus({ booking, payments }: Money) {
  const some = (...states: Payment["status"][]) => payments.some((p) => states.includes(p.status));
  if (booking.status === "confirmed") {
    const paid = payments.reduce((n, p) => (p.status === "paid" ? n + p.amountPaise : n), 0);
    if (booking.source === "staff") return "Arranged with reception";
    return paid >= booking.totalPaise ? "Paid in full" : "Advance paid";
  }
  if (some("refund_due", "refund_pending", "refund_failed")) return "Refund being processed";
  if (some("refunded")) return "Refunded";
  return some("paid") ? "Paid" : "Not paid";
}
