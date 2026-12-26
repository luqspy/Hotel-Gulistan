import { expect, test } from "vitest";
import { cartCookie, cartText, readCart } from "@/lib/cart";
import { MAX_ROOMS } from "@/lib/hotel";

const room = { slug: "triple-bed", adults: 3, children: 1, bedding: true };
const cart = { checkIn: "2027-01-05", checkOut: "2027-01-07", rooms: [room, { ...room, slug: "deluxe" }, { slug: "dining-hall", adults: 0, children: 0, bedding: false, day: "2027-01-06" }] };

test("a cart survives being saved, and a changed or broken cookie never breaks the page", () => {
  expect(readCart(cartText(cart))).toEqual(cart);
  for (const text of [undefined, "", "x", "2027-01-05", "2027-01-05_2027-01-07", "2027-02-31_2027-03-01_deluxe.2.0.0", "2027-01-05_2027-01-07_<script>.2.0.0", "2027-01-05_2027-01-07_deluxe.99.0.0", "2027-01-05_2027-01-07_hall.0.0.0", "2027-01-05_2027-01-07_deluxe.2.0.0.2027-01-05"]) expect(readCart(text)).toBeNull();
  expect(readCart(cartText({ ...cart, rooms: Array(50).fill(room) }))!.rooms).toHaveLength(MAX_ROOMS + 1);
  expect(cartCookie({ ...cart, rooms: [] }, true)).toContain("Max-Age=0");
});
