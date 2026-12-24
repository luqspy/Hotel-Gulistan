"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { hotel } from "@/lib/hotel";

// A shortcut for staff, not a lock: /staff asks everyone to sign in however they get there.
const CLICKS = Number(process.env.NEXT_PUBLIC_STAFF_LOGO_CLICKS) || 5;
const WITHIN_MS = 4000;

// Kept outside the component, because the first click may open the home page and draw a new header.
let recent: number[] = [];

export function Logo() {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  function count(event: React.MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    recent = [...recent.filter((t) => event.timeStamp - t < WITHIN_MS), event.timeStamp];
    if (recent.length < CLICKS) return;
    event.preventDefault();
    recent = [];
    setLeaving(true);
    setTimeout(() => router.push("/staff/login"), 350);
  }

  return (
    <>
      <Link href="/" onClick={count} className="select-none py-3 text-center font-display text-[min(1.65rem,6.2vw)] font-bold leading-none tracking-tight">{hotel.name}</Link>
      <span aria-hidden className={`pointer-events-none fixed inset-0 z-50 bg-ink transition-opacity duration-300 motion-reduce:transition-none ${leaving ? "opacity-100" : "opacity-0"}`} />
    </>
  );
}
