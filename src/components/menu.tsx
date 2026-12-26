"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { hotel, links } from "@/lib/hotel";
import { PageLink } from "./shikara-page-transition";

/** The menu for phones and small tablets. Wider screens show the links in the bar. */
export function Menu() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="lg:hidden">
      <button ref={button} className="tap px-5 font-semibold" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
        {open ? "Close" : "Menu"}
      </button>
      <nav id="menu" aria-label="Main" hidden={!open} className="absolute inset-x-0 top-full max-h-[calc(100dvh-4.5rem)] overflow-y-auto rounded-b-xl on-dark bg-ink px-5 py-6 text-ivory">
        <ul>
          {links.map((l) => (
            <li key={l.href}>{l.href.includes("#")
              ? <Link href={l.href} onClick={() => setOpen(false)} className="block py-3 font-display text-3xl hover:text-gold">{l.label}</Link>
              : <PageLink href={l.href} onClick={() => setOpen(false)} className="block py-3 font-display text-3xl hover:text-gold">{l.label}</PageLink>}</li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap gap-x-8">
          {hotel.phones.map((p) => <a key={p.href} href={p.href} className="tap">{p.label}</a>)}
          <a href={hotel.whatsapp} className="tap">WhatsApp</a>
          <Link href="/account" className="tap" onClick={() => setOpen(false)}>My bookings</Link>
        </div>
      </nav>
    </div>
  );
}
