"use client";

import { animate } from "motion/mini";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition, type ComponentProps } from "react";
import lake from "@/assets/shikara/lake.webp";
import soft from "@/assets/shikara/lake-soft.webp";
import shikara from "@/assets/shikara/shikara.webp";
import styles from "./shikara-page-transition.module.css";

/** Which page changes get the film. Every other link opens at once. */
const plays = (from: string, to: string) => from === "/" && to.split(/[?#]/)[0] === "/rooms";

// Seconds. The next page is asked for once the lake covers the old one, and shown from REVEAL.
const COVER = 0.4, REVEAL = 1.95, END = 2.9;
const CALM = 0.18; // the fade for visitors who ask for less motion
const LONGEST_WAIT = 8000; // ms: a page that never comes must not leave the screen covered

type Kind = "film" | "calm";
const GoContext = createContext<(href: string) => boolean>(() => false);

const wait = (seconds: number) => new Promise<void>((done) => setTimeout(done, seconds * 1000));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** An approaching boat grows by the same share each moment, not the same amount. That is what makes it look like distance. */
const steps = Array.from({ length: 41 }, (_, i) => i / 40);
const approach = steps.map((t) => {
  const p = t < 0.12 ? 0 : smooth((t - 0.12) / 0.88) * 0.55 + ((t - 0.12) / 0.88) * 0.45;
  const scale = 0.2 * Math.pow(12, p);
  const sway = Math.sin(t * Math.PI * 3) * (1 - t * 0.5);
  return `translate(${(-1.6 * p).toFixed(3)}cqw, ${(sway * 0.25).toFixed(3)}cqh) rotate(${(sway * 0.55).toFixed(3)}deg) scale(${scale.toFixed(4)})`;
});

let ready: Promise<unknown> | undefined;
/** Fetches the three pictures ahead of time, so pressing the button never waits for them. */
const prepare = () => (ready ??= Promise.all([lake, soft, shikara].map(({ src }) => {
  const picture = new window.Image();
  picture.src = src;
  return picture.decode();
})).catch((error) => { ready = undefined; throw error; }));

/**
 * Put this around the whole site. A PageLink from the home page to Rooms then plays the film: Dal Lake, a Shikara
 * coming towards you, and the next page behind it.
 */
export function ShikaraPageTransition({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [run, setRun] = useState<{ href: string; kind: Kind } | null>(null);
  const [loading, load] = useTransition();
  const busy = useRef(false);
  const arrived = useRef<(() => void) | null>(null);
  const cover = useRef<HTMLDivElement>(null);

  const go = useCallback((href: string) => {
    if (busy.current) return true; // Already on the way: ignore more presses.
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    busy.current = true;
    router.prefetch(href);
    // If the pictures aren't here yet, a short fade is better than a loading screen.
    void Promise.race([prepare().then(() => true, () => false), wait(0.15).then(() => false)])
      .then((pictures) => { if (busy.current) setRun({ href, kind: pictures && !calm ? "film" : "calm" }); });
    return true;
  }, [router]);

  // The home page fetches the pictures when it has nothing better to do, unless the visitor is saving data.
  useEffect(() => {
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (path !== "/" || saving || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => { prepare().catch(() => {}); }, 1200);
    return () => clearTimeout(timer);
  }, [path]);

  // Tells the film that the next page is really there.
  useEffect(() => { if (!loading) arrived.current?.(); }, [loading, path]);

  useLayoutEffect(() => {
    const el = cover.current;
    if (!run || !el) return;
    let over = false;
    const playing: ReturnType<typeof animate>[] = [];
    const play = (...args: Parameters<typeof animate>) => { const a = animate(...args); playing.push(a); return a; };
    const finish = () => { if (over) return; over = true; busy.current = false; arrived.current = null; setRun(null); };

    // Nothing behind the cover should scroll or take the keyboard while it plays.
    const block = (e: Event) => { if (e.cancelable) e.preventDefault(); };
    const keys = (e: KeyboardEvent) => { if (!e.ctrlKey && !e.metaKey && !e.altKey && /^(Tab|Enter| |Arrow|Page|Home|End)/.test(e.key)) e.preventDefault(); };
    const options = { passive: false, capture: true } as const;
    addEventListener("wheel", block, options); addEventListener("touchmove", block, options); addEventListener("keydown", keys, true);
    addEventListener("popstate", finish); // Back and Forward stay instant.

    const open = () => {
      const there = new Promise<void>((done) => { arrived.current = done; });
      load(() => router.push(run.href));
      return Promise.race([there, wait(LONGEST_WAIT / 1000)]);
    };

    async function calm() {
      await play(el!, { opacity: [0, 1] }, { duration: CALM });
      if (over) return;
      await open();
      if (over) return;
      await play(el!, { opacity: [1, 0] }, { duration: CALM });
    }

    async function film() {
      const part = (name: string) => el!.querySelectorAll<HTMLElement>(`.${name}`);
      play(el!, { opacity: [0, 1] }, { duration: COVER, ease: "easeOut" });
      const scene = [
        play(part(styles.boat), { transform: approach }, { duration: END, ease: "linear" }),
        play(part(styles.lake), { transform: ["scale(1)", "scale(1.05)"] }, { duration: END, ease: "easeInOut" }),
        play(part(styles.soft), { opacity: [0, 0, 1] }, { duration: REVEAL, times: [0, 0.3, 1], ease: "easeInOut" }),
        play(part(styles.dusk), { opacity: [0, 0, 0.8] }, { duration: REVEAL + 0.1, times: [0, 0.6, 1], ease: "easeInOut" }),
        ...[...part(styles.water)].map((band, i) => play(band, { transform: [0, 1, 0, -1, 0].map((x) => `translateX(${x * (i ? -0.35 : 0.35)}cqw)`) }, { duration: END, ease: "easeInOut" })),
        ...[...part(styles.ripple)].map((ring, i) => play(ring, { transform: ["scale(0.7)", "scale(1.7)"], opacity: [0, 0.8, 0] }, { duration: 1.3, delay: 0.35 + i * 0.5, ease: "easeOut" })),
      ];
      await wait(COVER);
      if (over) return;
      const there = open();
      await wait(REVEAL - COVER);
      if (over) return;
      // A slow page: hold the scene, still and dark, instead of showing a half-ready one.
      let here = false;
      void there.then(() => { here = true; });
      await Promise.resolve();
      if (!here) { scene.forEach((a) => a.pause()); await there; if (over) return; scene.forEach((a) => a.play()); }
      await play(el!, { opacity: [1, 0] }, { duration: END - REVEAL, ease: "easeInOut" });
    }

    void (run.kind === "film" ? film() : calm()).catch(() => { if (!over) router.push(run.href); }).finally(finish);
    return () => {
      over = true;
      playing.forEach((a) => a.stop());
      removeEventListener("wheel", block, options); removeEventListener("touchmove", block, options); removeEventListener("keydown", keys, true);
      removeEventListener("popstate", finish);
    };
  }, [run, router]);

  const picture = { unoptimized: true, loading: "eager", draggable: false } as const;
  return (
    <GoContext value={go}>
      {children}
      {run?.kind === "calm" && <div ref={cover} aria-hidden className={styles.calm} />}
      {run?.kind === "film" && (
        <div ref={cover} aria-hidden className={styles.film}>
          <div className={styles.stage}>
            <div className={styles.lake}>
              <Image src={lake} alt="" {...picture} />
              <div className={styles.water}><Image src={lake} alt="" {...picture} /></div>
              <div className={styles.water}><Image src={lake} alt="" {...picture} /></div>
              <div className={styles.soft}><Image src={soft} alt="" {...picture} /></div>
            </div>
            <div className={styles.boat}>
              <span className={styles.ripple} /><span className={styles.ripple} /><span className={styles.ripple} />
              <Image src={shikara} alt="" {...picture} />
            </div>
          </div>
          <div className={styles.dusk} />
        </div>
      )}
    </GoContext>
  );
}

/** A normal link that plays the film when it leads from the home page to Rooms. New tabs and Back behave as usual. */
export function PageLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const go = use(GoContext);
  const path = usePathname();
  return <Link {...props} href={href} onNavigate={(e) => { if (plays(path, href) && go(href)) e.preventDefault(); }} />;
}
