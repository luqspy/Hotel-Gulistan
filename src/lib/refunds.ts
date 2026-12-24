import type { Payment } from "@/db/schema";

/** The hotel's refund rule. The policy page, the staff page and the refunds themselves all read it from here. */
export const REFUND_SHARES = [100, 50, 30] as const;
export type RefundShare = (typeof REFUND_SHARES)[number];

/** Check-in is counted from the latest arrival time, 11 PM in Srinagar, because no earlier time is promised anywhere. */
const CHECK_IN_AT = "T23:00:00+05:30";

/** 48 hours or more before check-in: everything. 24 to 48 hours: half. Later than that: 30%. */
export function refundShare(checkIn: string, cancelledAt: Date): RefundShare {
  const hours = (Date.parse(checkIn + CHECK_IN_AT) - cancelledAt.getTime()) / 3_600_000;
  return hours >= 48 ? 100 : hours >= 24 ? 50 : 30;
}

/** The rule in words, for guests. */
export const refundRule = ["48 hours or more before check-in: a full refund.", "24 to 48 hours before check-in: 50% of what you paid.", "Less than 24 hours before check-in: 30% of what you paid."];

/** At least ₹1, the least Razorpay sends, and never more than was paid. */
export const shareOf = (amountPaise: number, share: number) => Math.min(amountPaise, Math.max(100, Math.round((amountPaise * share) / 100)));

type Money = Pick<Payment, "status" | "amountPaise" | "refundPaise">;

/** What goes back to the guest. Without a set amount, all of it does. */
export const refundOf = (p: Money) => p.refundPaise ?? p.amountPaise;

/** What the hotel keeps of a payment. src/lib/desk.ts says the same in SQL. */
export function keptOf(p: Money) {
  if (p.status === "paid") return p.amountPaise;
  return ["refund_due", "refund_pending", "refund_failed", "refunded"].includes(p.status) ? p.amountPaise - refundOf(p) : 0;
}
