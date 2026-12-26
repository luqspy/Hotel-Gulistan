"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { hotel } from "@/lib/hotel";

export type DeskLink = { href: string; label: string };

/** The staff menu: down the side on a computer, behind a button on a phone. */
export function DeskMenu({ groups, children }: { groups: { title: string; links: DeskLink[] }[]; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const here = (href: string) => (href === "/staff" ? path === href : path === href || path.startsWith(`${href}/`));
  return (
    <header className="on-dark bg-ink text-ivory lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:overflow-y-auto">
      <div className="flex items-center justify-between gap-4 px-5 py-3 lg:block lg:px-6 lg:pb-2 lg:pt-7">
        <p className="font-display text-2xl text-gold">{hotel.name}<span className="block font-sans text-base text-ivory/70 max-lg:hidden">Staff</span></p>
        <button type="button" className="tap font-semibold lg:hidden" aria-expanded={open} aria-controls="desk-menu" onClick={() => setOpen(!open)}>{open ? "Close" : "Menu"}</button>
      </div>
      <div id="desk-menu" className={`flex-1 flex-col px-3 pb-5 lg:flex ${open ? "flex" : "hidden"}`} onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
        <nav aria-label="Staff">
          {groups.filter((g) => g.links.length).map((g) => (
            <div key={g.title} className="mt-5">
              <p className="px-3 pb-1 text-sm text-ivory/60">{g.title}</p>
              {g.links.map((l) => (
                <Link key={l.href} href={l.href} aria-current={here(l.href) ? "page" : undefined} className="flex min-h-11 items-center rounded-lg px-3 font-semibold hover:bg-white/8 aria-[current]:bg-white/14 aria-[current]:text-gold">{l.label}</Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-6 border-t border-white/15 pt-4 lg:mt-auto">{children}</div>
      </div>
    </header>
  );
}

/** Works out the tax in any amount, without saving anything. */
export function TaxCalculator({ rate }: { rate: number }) {
  const [amount, setAmount] = useState("");
  const [percent, setPercent] = useState(String(rate));
  const [inside, setInside] = useState(true);
  const a = Number(amount), p = Number(percent);
  const ready = amount !== "" && percent !== "" && a > 0 && p >= 0 && p <= 100;
  const paise = Math.round(a * 100);
  const tax = Math.round(inside ? (paise * p) / (100 + p) : (paise * p) / 100);
  const show = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(n / 100);
  const rows: [string, number][] = [["Before tax", inside ? paise - tax : paise], ["Tax", tax], ["With tax", inside ? paise : paise + tax]];
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="font-semibold">Amount (₹)<input className="field mt-1 font-normal" type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="font-semibold">Tax rate (%)<input className="field mt-1 font-normal" type="number" min={0} max={100} step="0.01" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} /></label>
      </div>
      <fieldset className="mt-3 flex flex-wrap gap-x-6">
        <legend className="sr-only">Is the tax already in the amount?</legend>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" className="size-5" checked={inside} onChange={() => setInside(true)} />Tax is already in it</label>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" className="size-5" checked={!inside} onChange={() => setInside(false)} />Add tax on top</label>
      </fieldset>
      <dl role="status" className="mt-3 divide-y divide-line border-t border-line">
        {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2"><dt>{label}</dt><dd className="font-semibold tabular-nums">{ready ? show(value) : "–"}</dd></div>)}
      </dl>
    </div>
  );
}
