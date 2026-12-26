import { isDate } from "./dates";
import { MAX_ROOMS } from "./hotel";
import type { Choice } from "./pricing";

export type CartRoom = Omit<Choice, "typeId"> & { slug: string };
export type Cart = { checkIn: string; checkOut: string; rooms: CartRoom[] };

/** Kept in a cookie, so the server can draw the cart. It holds no personal details. */
export const CART_COOKIE = "gulistan_cart";
const CART_DAYS = 7;

/** "2027-01-05_2027-01-07_deluxe.2.0.0": the dates, then each room's type, adults, children and bedding. A hall has 0 adults, and its day at the end. */
export const cartText = (cart: Cart) =>
  [cart.checkIn, cart.checkOut, ...cart.rooms.map((r) => [r.slug, r.adults, r.children, Number(r.bedding), ...(r.day ? [r.day] : [])].join("."))].join("_");

export const isHall = (room: CartRoom) => room.adults === 0;

/** Null when there is no cart. A visitor can edit the cookie, so anything odd is dropped; booking checks it all again. */
export function readCart(text: string | undefined): Cart | null {
  const [checkIn, checkOut, ...list] = (text ?? "").split("_");
  if (!isDate(checkIn) || !isDate(checkOut)) return null;
  const rooms = list.slice(0, MAX_ROOMS + 1).flatMap((part) => {
    const found = /^([a-z0-9-]{1,60})\.(\d)\.(\d)\.([01])(?:\.(\d{4}-\d{2}-\d{2}))?$/.exec(part);
    return found && Boolean(found[5]) === (found[2] === "0") ? [{ slug: found[1], adults: Number(found[2]), children: Number(found[3]), bedding: found[4] === "1", ...(isDate(found[5]) ? { day: found[5] } : {}) }] : [];
  });
  return rooms.length ? { checkIn, checkOut, rooms } : null;
}

export const cartCookie = (cart: Cart, secure: boolean) =>
  `${CART_COOKIE}=${cart.rooms.length ? cartText(cart) : ""}; Path=/; Max-Age=${cart.rooms.length ? CART_DAYS * 86_400 : 0}; SameSite=Lax${secure ? "; Secure" : ""}`;
