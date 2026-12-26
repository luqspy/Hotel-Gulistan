"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import type { Photo } from "@/lib/catalogue";

/** Swipe on a phone, or use the buttons or arrow keys. The browser's own scrolling does the moving. */
export function PhotoSlider({ photos, name, sizes, className, first }: { photos: Photo[]; name: string; sizes: string; className: string; first?: boolean }) {
  const track = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  if (!photos.length) return <div className={`grid place-items-center bg-sand text-muted ${className}`}>Photos coming soon</div>;

  const go = (to: number) => track.current?.scrollTo({ left: to * track.current.clientWidth });
  const button = "absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-ink/75 text-ivory hover:bg-ink disabled:invisible";
  const many = photos.length > 1;
  return (
    <div role="group" aria-label={`Photos of ${name}`} className="on-dark relative">
      <ul
        ref={track} tabIndex={many ? 0 : undefined} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className={`flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain motion-safe:scroll-smooth [scrollbar-width:none] ${className}`}
      >
        {photos.map((p, i) => (
          <li key={p.id} className="relative h-full w-full shrink-0 snap-center snap-always bg-sand">
            <Image src={`/photos/${p.id}`} alt={p.alt} fill sizes={sizes} priority={first && i === 0} className="object-cover" />
          </li>
        ))}
      </ul>
      {many && (
        <>
          <button type="button" className={`${button} left-2`} onClick={() => go(at - 1)} disabled={at === 0} aria-label="Previous photo"><Arrow left /></button>
          <button type="button" className={`${button} right-2`} onClick={() => go(at + 1)} disabled={at >= photos.length - 1} aria-label="Next photo"><Arrow /></button>
          <p role="status" className="absolute bottom-2 right-2 rounded-full bg-ink/75 px-3 text-sm leading-7 text-ivory tabular-nums"><span className="sr-only">Photo </span>{at + 1} / {photos.length}</p>
        </>
      )}
    </div>
  );
}

const Arrow = ({ left }: { left?: boolean }) => (
  <svg viewBox="0 0 24 24" className={`size-5 ${left ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 5 7 7-7 7" /></svg>
);
