"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { CART_COOKIE, cartCookie, isHall, readCart, type Cart } from "@/lib/cart";
import { formatDate } from "@/lib/dates";
import { plural } from "@/lib/format";
import { MAX_ROOMS } from "@/lib/hotel";
import type { TypeOnSale } from "@/lib/catalogue";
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
  return <Link href="/cart" className={className}>Cart{rooms > 0 && <span className="ml-1.5 tabular-nums">({rooms}<span className="sr-only"> in it</span>)</span>}</Link>;
}

type Adding = { type: Pick<TypeOnSale, "slug" | "name" | "left" | "hall" | "freeDays">; stay: Stay; first: string };

/** Adds rooms of one type to the cart, or takes them out. A hall goes in once, for the first free day; the cart lets the guest pick another. */
export function AddRoom({ type: { slug, name, left, hall, freeDays }, stay, first }: Adding) {
  const cart = useCart(first);
  const rooms = cart?.rooms ?? [];
  const mine = rooms.filter((r) => r.slug === slug).length;
  const full = !hall && rooms.filter((r) => !isHall(r)).length >= MAX_ROOMS;
  const add = () => saveCart({ ...stay, rooms: [...rooms, hall ? { slug, adults: 0, children: 0, bedding: false, day: freeDays[0] } : { slug, adults: 2, children: 0, bedding: false }] });
  const remove = () => saveCart({ ...stay, rooms: rooms.toSpliced(rooms.findLastIndex((r) => r.slug === slug), 1) });

  if (!mine) {
    return (
      <div>
        <button type="button" className="btn" disabled={left < 1 || full} style={{ cursor: left < 1 || full ? "not-allowed" : undefined }} onClick={add}>{left < 1 ? (hall ? "Not free" : "Sold out") : "Add to cart"}<span className="sr-only">: {name}</span></button>
        {full && left > 0 && <p className="mt-2 text-muted">Your cart is full.</p>}
      </div>
    );
  }
  if (hall) return <div className="flex flex-wrap items-center gap-x-5 gap-y-2"><Link className="btn-plain" href="/cart">In your cart</Link><button type="button" className="link" onClick={remove}>Remove<span className="sr-only"> {name}</span></button></div>;
  const step = "grid size-12 place-items-center rounded-lg border-[1.5px] border-ink text-2xl leading-none disabled:border-line disabled:text-muted";
  return (
    <div>
      <div className="inline-flex items-center gap-3">
        <button type="button" className={step} onClick={remove} aria-label={`Take one ${name} out of the cart`}>−</button>
        <span role="status" className="min-w-18 text-center font-semibold tabular-nums">{mine} in cart</span>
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
  const beds = cart.rooms.filter((r) => !isHall(r)).length;
  const what = [beds && plural(beds, "room"), cart.rooms.length > beds && "the hall"].filter(Boolean).join(" and ");
  return (
    <div className="on-dark sticky bottom-0 z-10 rounded-t-xl bg-ink text-ivory">
      <div className="shell flex items-center justify-between gap-x-5 py-3">
        <p><strong>{what[0].toUpperCase() + what.slice(1)} in your cart</strong><span className="block text-ivory/80 max-sm:hidden">{formatDate(checkIn)} to {formatDate(checkOut)}</span></p>
        <Link className="btn" href="/cart"><span className="whitespace-nowrap">View cart</span></Link>
      </div>
    </div>
  );
}
