"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { consentCookie, readConsent, type Consent } from "@/lib/consent";

const mapOn = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY);

const listeners = new Set<() => void>();
let settingsOpen = false;
let opener: HTMLElement | null = null;
const changed = () => listeners.forEach((tell) => tell());
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

/** null while the server draws the page, which can't know the visitor's choice. */
export const useConsent = () => useSyncExternalStore<Consent | null>(subscribe, () => readConsent(document.cookie), () => null);

export function allow(choice: "none" | "map") {
  const before = readConsent(document.cookie);
  document.cookie = consentCookie(choice, location.protocol === "https:");
  settingsOpen = false;
  // Google's script can't be unloaded, so start the page again without it.
  if (before === "map" && choice === "none" && "google" in window) return location.reload();
  changed();
  opener?.focus();
  opener = null;
}

export function CookieSettings({ className }: { className?: string }) {
  return <button type="button" className={className} onClick={(e) => { opener = e.currentTarget; settingsOpen = true; changed(); }}>Cookie settings</button>;
}

function Panel({ consent, asked }: { consent: Consent; asked: boolean }) {
  const [custom, setCustom] = useState(asked);
  const [map, setMap] = useState(consent === "map");
  const heading = useRef<HTMLHeadingElement>(null);

  // Only when the visitor opened it. On a first visit it must not take the keyboard away from the page.
  useEffect(() => { if (custom) heading.current?.focus(); }, [custom]);

  return (
    <section aria-labelledby="cookies-title" className="on-dark cookies fixed inset-x-0 bottom-0 z-30 max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-white/15 bg-ink text-ivory">
      <div className="shell grid items-center gap-x-12 gap-y-4 py-5 lg:grid-cols-[1fr_auto]">
        <div className="max-w-2xl">
          <h2 ref={heading} tabIndex={-1} id="cookies-title" className="text-2xl outline-none">{custom ? "Cookie settings" : "Cookies"}</h2>
          <p className="mt-1">
            We use cookies the site needs to work.{" "}
            {mapOn ? "If you allow it, we also show a Google map, and Google may set its own." : "If we add a Google map later, it will load only if you allow it."}{" "}
            <Link className="link mr-5" href="/policies/cookies">Cookie policy</Link>
            {!custom && <button type="button" className="tap font-semibold underline underline-offset-4 sm:hidden" onClick={() => setCustom(true)}>Customise</button>}
          </p>
          {custom && (
            <div className="mt-4 grid gap-3">
              <label className="flex gap-4"><input type="checkbox" checked disabled className="mt-1 size-5 shrink-0" /><span><strong>Needed cookies</strong><span className="block">Sign-in, your cart, your bookings and this choice. Always on.</span></span></label>
              <label className="flex cursor-pointer gap-4"><input type="checkbox" checked={map} onChange={(e) => setMap(e.target.checked)} className="mt-1 size-5 shrink-0" /><span><strong>Google map</strong><span className="block">Google receives your internet address and may set cookies.</span></span></label>
            </div>
          )}
        </div>
        <div className="grid gap-3 max-sm:grid-cols-2 max-sm:*:px-2 sm:flex">
          <button type="button" className="btn" onClick={() => allow("map")}>Accept all</button>
          <button type="button" className="btn" onClick={() => allow("none")}>Reject non-essential</button>
          {custom ? <button type="button" className="btn-light max-sm:col-span-2" onClick={() => allow(map ? "map" : "none")}>Save my choice</button>
            : <button type="button" className="btn-light max-sm:hidden" onClick={() => setCustom(true)}>Customise</button>}
        </div>
      </div>
    </section>
  );
}

/** Asks once, then stays away until the visitor opens it from the foot of the page. */
export function CookieBanner() {
  const consent = useConsent();
  const asked = useSyncExternalStore(subscribe, () => settingsOpen, () => false);
  if (consent === null || (consent !== "unset" && !asked)) return null;
  return <Panel key={String(asked)} consent={consent} asked={asked} />;
}
