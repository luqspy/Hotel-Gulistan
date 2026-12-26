"use client";

import { useEffect, useRef, useState } from "react";
import { hotel } from "@/lib/hotel";
import { allow, useConsent } from "./cookies";

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID;

// Only the parts of Google's library used here.
type Maps = {
  Map: new (el: HTMLElement, options: object) => object;
  marker: { AdvancedMarkerElement: new (options: object) => object };
  Marker: new (options: object) => object;
};
type MapWindow = Window & { google?: { maps: Maps }; gm_authFailure?: () => void; hotelMapReady?: () => void };

let loading: Promise<Maps> | undefined;
function loadMaps() {
  return (loading ??= new Promise<Maps>((resolve, reject) => {
    const w = window as MapWindow;
    w.hotelMapReady = () => resolve(w.google!.maps);
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key: KEY!, v: "quarterly", loading: "async", libraries: "marker", region: "IN", callback: "hotelMapReady" })}`;
    script.async = true;
    script.onerror = () => { loading = undefined; script.remove(); reject(new Error("maps")); };
    document.head.append(script);
  }));
}

function pin() {
  const el = document.createElement("div");
  el.className = "rounded-lg border-2 border-gold bg-ink px-4 py-2 font-display text-xl text-ivory";
  el.textContent = hotel.name;
  return el;
}

/** Google's map, fetched only if the visitor allows it and gets near it. Without a key there is no map, only the directions beside it. */
export function HotelMap() {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const allowed = useConsent() === "map";

  useEffect(() => {
    const el = box.current;
    if (!KEY || !allowed || !el) return;
    let gone = false;
    (window as MapWindow).gm_authFailure = () => setFailed(true); // Google calls this for a wrong or blocked key.
    const watcher = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      watcher.disconnect();
      try {
        const maps = await loadMaps();
        if (gone) return;
        const map = new maps.Map(el, { center: hotel.position, zoom: 16, mapId: MAP_ID, gestureHandling: "cooperative", streetViewControl: false, mapTypeControl: false });
        // Google allows a custom marker only on maps that have a map ID.
        if (MAP_ID) new maps.marker.AdvancedMarkerElement({ map, position: hotel.position, title: hotel.name, content: pin() });
        else new maps.Marker({ map, position: hotel.position, title: hotel.name });
      } catch { if (!gone) setFailed(true); }
    }, { rootMargin: "400px" });
    watcher.observe(el);
    return () => { gone = true; watcher.disconnect(); };
  }, [allowed]);

  if (!KEY) return null;
  if (!allowed) {
    return (
      <div className="shell grid h-[26rem] place-content-center justify-items-center gap-5 rounded-2xl bg-sand px-5 text-center text-ink md:h-[34rem]">
        <p className="max-w-md">The map comes from Google, which receives your internet address and may set cookies.</p>
        <button type="button" className="btn" onClick={() => allow("map")}>Show the map</button>
      </div>
    );
  }
  if (failed) return <p className="shell py-10">The map didn&apos;t load. <a className="link" href={hotel.maps}>Open it in Google Maps</a></p>;
  return <div ref={box} role="region" aria-label={`Map showing ${hotel.name}`} className="shell h-[26rem] overflow-hidden rounded-2xl bg-sand text-ink md:h-[34rem]" />;
}
