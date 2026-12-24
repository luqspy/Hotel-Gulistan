import type { Coupon } from "@/db/schema";
import { nightsBetween, today } from "./dates";
import { rupees } from "./format";

export type Plan = "full" | "advance";

/** Reserve Now takes this share of the total after any discount. */
export const ADVANCE_PERCENT = 30;

/** Razorpay's smallest payment. */
const MIN_PAYMENT_PAISE = 100;

export const advanceOf = (totalPaise: number) => Math.round((totalPaise * ADVANCE_PERCENT) / 100);
export const dueNow = (totalPaise: number, plan: Plan) => (plan === "full" ? totalPaise : advanceOf(totalPaise));

type Terms = Pick<Coupon, "kind" | "value" | "minPaise" | "maxDiscountPaise" | "expiresOn" | "active">;

/** Why a coupon can't be used on this amount, or null. Usage limits need the database: see bookings.ts. */
export function couponProblem(coupon: Terms | undefined, subtotalPaise: number, now = new Date()): string | null {
  if (!coupon?.active) return "That coupon code isn't valid.";
  if (coupon.expiresOn && coupon.expiresOn < today(now)) return "That coupon has expired.";
  if (subtotalPaise < coupon.minPaise) return `That coupon needs a stay of ${rupees(coupon.minPaise)} or more.`;
  if (dueNow(subtotalPaise - discountOf(coupon, subtotalPaise), "advance") < MIN_PAYMENT_PAISE) {
    return "That coupon covers the whole stay, so it can't be used online. Please call reception.";
  }
  return null;
}

function discountOf(coupon: Terms, subtotalPaise: number) {
  const full = coupon.kind === "percent" ? Math.round((subtotalPaise * coupon.value) / 100) : coupon.value;
  return Math.min(full, coupon.maxDiscountPaise ?? full, subtotalPaise);
}

export type Price = { subtotalPaise: number; discountPaise: number; totalPaise: number };

export function priceStay(nightlyPaise: number, stay: { checkIn: string; checkOut: string }, coupon?: Terms): Price {
  const subtotalPaise = nightlyPaise * nightsBetween(stay.checkIn, stay.checkOut);
  const discountPaise = coupon ? discountOf(coupon, subtotalPaise) : 0;
  return { subtotalPaise, discountPaise, totalPaise: subtotalPaise - discountPaise };
}
