import type { Coupon, Extras, RoomType } from "@/db/schema";
import { nightsBetween, today } from "./dates";
import { plural, rupees } from "./format";
import { CHILD_UNDER } from "./hotel";

export type Plan = "full" | "advance";

/** Reserve Now takes this share of the total after any discount. */
export const ADVANCE_PERCENT = 30;

/** Razorpay's smallest payment. */
const MIN_PAYMENT_PAISE = 100;

export const advanceOf = (totalPaise: number) => Math.round((totalPaise * ADVANCE_PERCENT) / 100);
export const dueNow = (totalPaise: number, plan: Plan) => (plan === "full" ? totalPaise : advanceOf(totalPaise));

export type Terms = Pick<Coupon, "kind" | "value" | "minPaise" | "maxDiscountPaise" | "expiresOn" | "active">;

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

/** What one room costs for one night. `nights` is only set when it isn't the length of the stay: a hall is for one day. */
export type Nightly = { roomPaise: number; beddingPaise: number; nights?: number };
/** What a guest picks for one room. A hall has a day of its own, and no people. */
export type Choice = { typeId: string; adults: number; children: number; bedding: boolean; day?: string };
type Offer = Pick<RoomType, "pricePaise" | "adults" | "children" | "bedding" | "hall">;

/** Why these people can't share this room, or null. An extra bedding makes room for one more person of any age. */
export function peopleProblem(type: Offer & { name: string }, { adults, children, bedding }: Omit<Choice, "typeId" | "day">): string | null {
  if (bedding && !type.bedding) return `Extra bedding isn't available in ${type.name}.`;
  if (type.hall) return null;
  if (adults < 1) return "Every room needs at least one adult.";
  const extra = bedding ? 1 : 0;
  if (adults > type.adults + extra || adults + children > type.adults + type.children + extra) {
    const kids = type.children ? ` and ${type.children} ${type.children === 1 ? "child" : "children"} under ${CHILD_UNDER}` : "";
    return `${type.name} sleeps ${plural(type.adults, "adult")}${kids}${type.bedding ? ", and one more person with extra bedding" : ""}.`;
  }
  return null;
}

export const nightly = (type: Offer, choice: Pick<Choice, "bedding">, extras: Pick<Extras, "beddingPaise">): Nightly => ({
  roomPaise: type.pricePaise,
  beddingPaise: choice.bedding ? extras.beddingPaise : 0,
  ...(type.hall ? { nights: 1 } : {}),
});

const nightTotal = (n: Nightly) => n.roomPaise + n.beddingPaise;
/** What one room or hall costs for its part of the stay. */
export const lineTotal = (n: Nightly, stay: { checkIn: string; checkOut: string }) => nightTotal(n) * (n.nights ?? nightsBetween(stay.checkIn, stay.checkOut));

export function priceStay(rooms: Nightly[], stay: { checkIn: string; checkOut: string }, coupon?: Terms): Price {
  const subtotalPaise = rooms.reduce((sum, r) => sum + lineTotal(r, stay), 0);
  const discountPaise = coupon ? discountOf(coupon, subtotalPaise) : 0;
  return { subtotalPaise, discountPaise, totalPaise: subtotalPaise - discountPaise };
}
