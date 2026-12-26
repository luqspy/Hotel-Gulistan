"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { CART_COOKIE, cartCookie, readCart, type Cart } from "@/lib/cart";
import { formatDate } from "@/lib/dates";
import { plural } from "@/lib/format";
import { MAX_ROOMS } from "@/lib/hotel";
import type { Stay } from "@/lib/stay-params";

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((tell) => tell());
function subscribe(tell: () => void) {
  listeners.add(tell);
  addEventListener("focus", tell); // Another tab may have changed it.
  return () => { listeners.delete(tell); removeEventListener("focus", tell); };
}
const text = () => document.cookie.split(/;\s*/).find((c) => c.startsWith(`${CART_COOKIE}=`))?.slice(CART_COOKIE.length + 1) ?? "";

/** `first` is the cookie as the server read it, for pages the server draws from it. */
export const useCart = (first = "") => readCart(useSyncExternalStore(subscribe, text, () => first));

export function saveCart(cart: Cart) {
  document.cookie = cartCookie(cart, location.protocol === "https:");
  changed();
}

export function CartLink({ className }: { className?: string }) {
  const rooms = useCart()?.rooms.length ?? 0;
  return <Link href="/cart" className={className}>Cart{rooms > 0 && <span className="ml-1.5 tabular-nums">({rooms}<span className="sr-only"> {rooms === 1 ? "room" : "rooms"}</span>)</span>}</Link>;
}

/** Adds rooms of one type to the cart, or takes them out. */
export function AddRoom({ slug, name, left, stay, first }: { slug: string; name: string; left: number; stay: Stay; first: string }) {
  const cart = useCart(first);
  const rooms = cart?.rooms ?? [];
  const mine = rooms.filter((r) => r.slug === slug).length;
  const full = rooms.length >= MAX_ROOMS;
  const add = () => saveCart({ ...stay, rooms: [...rooms, { slug, adults: 2, children: 0, bedding: false, dining: false }] });
  const remove = () => saveCart({ ...stay, rooms: rooms.toSpliced(rooms.findLastIndex((r) => r.slug === slug), 1) });

  if (!mine) {
    return (
      <div>
        <button type="button" className="btn" disabled={left < 1 || full} style={{ cursor: left < 1 || full ? "not-allowed" : undefined }} onClick={add}>{left < 1 ? "Sold out" : "Add to cart"}<span className="sr-only">: {name}</span></button>
        {full && left > 0 && <p className="mt-2 text-muted">Your cart is full.</p>}
      </div>
    );
  }
  const step = "grid size-12 place-items-center rounded-sm border-[1.5px] border-ink text-2xl leading-none disabled:border-line disabled:text-muted";
  return (
    <div>
      <div className="inline-flex items-center gap-4">
        <button type="button" className={step} onClick={remove} aria-label={`Take one ${name} out of the cart`}>−</button>
        <span role="status" className="min-w-24 text-center font-semibold tabular-nums">{mine} in cart</span>
        <button type="button" className={step} onClick={add} disabled={mine >= left || full} aria-label={`Add another ${name}`}>+</button>
      </div>
      {mine > left ? <p className="mt-2 font-semibold text-danger">{left ? `Only ${left} left` : "Sold out"} for these dates</p>
        : full ? <p className="mt-2 text-muted">Up to {MAX_ROOMS} rooms online. For more, call us.</p>
          : mine === left && <p className="mt-2 text-muted">That&apos;s all we have left</p>}
    </div>
  );
}

/** Stays in view on the room pages while there is something in the cart. */
export function CartBar({ stay, first }: { stay: Stay; first: string }) {
  const cart = useCart(first);
  const { checkIn, checkOut } = stay;

  // Searching new dates moves the whole cart to them: one booking has one set of dates.
  useEffect(() => {
    if (cart && (cart.checkIn !== checkIn || cart.checkOut !== checkOut)) saveCart({ ...cart, checkIn, checkOut });
  }, [cart, checkIn, checkOut]);

  if (!cart) return null;
  return (
    <div className="on-dark sticky bottom-0 z-10 bg-ink text-ivory">
      <div className="shell flex flex-wrap items-center justify-between gap-x-8 gap-y-2 py-3">
        <p><strong>{plural(cart.rooms.length, "room")} in your cart</strong><span className="block text-ivory/80">{formatDate(checkIn)} to {formatDate(checkOut)}</span></p>
        <Link className="btn" href="/cart">View cart and book</Link>
      </div>
    </div>
  );
}
