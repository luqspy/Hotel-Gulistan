"use client";

import { useEffect, useRef, useState } from "react";
import { hotel } from "@/lib/hotel";

type Turnstile = { render(box: HTMLElement, options: Record<string, unknown>): string; remove(id: string): void };
declare global {
  interface Window { turnstile?: Turnstile }
}

function loadTurnstile() {
  return new Promise<Turnstile>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("blocked")));
    script.onerror = () => { script.remove(); reject(new Error("blocked")); };
    document.head.append(script);
  });
}

/** Cloudflare's check that a person is booking. Gives an answer to send with the form, or "" while there is none. Give it a new key for a new check. */
export function RobotCheck({ siteKey, onAnswer }: { siteKey: string; onAnswer: (answer: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let id: string | undefined;
    let gone = false;
    loadTurnstile().then((turnstile) => {
      if (gone || !box.current) return;
      id = turnstile.render(box.current, {
        sitekey: siteKey,
        action: "book",
        theme: "light",
        size: box.current.offsetWidth < 300 ? "compact" : "flexible", // Flexible needs 300 pixels.
        callback: (answer: string) => { setFailed(false); onAnswer(answer); },
        "expired-callback": () => onAnswer(""),
        "timeout-callback": () => onAnswer(""),
        "error-callback": () => { onAnswer(""); setFailed(true); return true; },
      });
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; if (id) window.turnstile?.remove(id); };
  }, [siteKey, onAnswer]);

  return (
    <div className="mt-5">
      <div ref={box} className="min-h-[65px]" />
      {failed && (
        <p role="alert" className="mt-2 font-semibold text-danger">
          The security check didn&apos;t load. Turn off any ad blocker for this page and reload it, or call{" "}
          <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a> to book.
        </p>
      )}
    </div>
  );
}
