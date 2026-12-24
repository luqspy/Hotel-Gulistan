"use client";

import { animate } from "motion/mini";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useRef, useTransition, type ComponentProps } from "react";
import { breakGlass, type Point } from "@/lib/shards";

const CRACK = 0.2; // seconds
const FALL = 0.4;
const GIVE_UP_MS = 6000; // a very slow page: put the old one back, still usable

/** `always` is for steps that must not be lost, like opening a new booking: it cuts short an effect that is still playing. */
type Go = (href: string, from?: Point, always?: boolean) => void;
const GoContext = createContext<Go>(() => {});
/** Opens another page of this site with the glass effect. The page starts loading at once; only the picture waits. */
export const useGlass = () => use(GoContext);

const SVG = "http://www.w3.org/2000/svg";
let pressed: Point | null = null;

/** A still copy of what is on screen, scrolled to the same place. */
function copyPage() {
  const pane = document.createElement("div");
  pane.className = "glass-pane";
  for (const child of document.body.children) {
    if (/^(SCRIPT|STYLE|TEMPLATE|NEXTJS-PORTAL|NEXT-ROUTE-ANNOUNCER)$/.test(child.tagName) || child.classList.contains("glass")) continue;
    const copy = child.cloneNode(true) as Element;
    const before = child.querySelectorAll("*"), after = copy.querySelectorAll("*");
    const drop: Element[] = [];
    before.forEach((el, i) => {
      const twin = after[i];
      twin.removeAttribute("id");
      if (el instanceof HTMLInputElement && twin instanceof HTMLInputElement) { twin.value = el.value; twin.checked = el.checked; twin.removeAttribute("name"); }
      else if (el instanceof HTMLTextAreaElement) (twin as HTMLTextAreaElement).value = el.value;
      else if (el instanceof HTMLSelectElement) (twin as HTMLSelectElement).selectedIndex = el.selectedIndex;
      else if (el instanceof HTMLImageElement) { (twin as HTMLImageElement).loading = "eager"; (twin as HTMLImageElement).decoding = "sync"; }
      else if (/^(SCRIPT|IFRAME|VIDEO)$/.test(el.tagName)) drop.push(twin);
      if (el instanceof HTMLElement && el.style.opacity === "0") drop.push(twin); // Faded-out layers cost memory and show nothing.
    });
    drop.forEach((el) => el.remove());
    pane.append(copy);
  }
  return pane;
}

function crackedCopy(from: Point) {
  const glass = document.createElement("div");
  glass.className = "glass";
  glass.setAttribute("aria-hidden", "true");
  glass.inert = true;
  const { innerWidth: w, innerHeight: h } = window;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pane = copyPage();
  const top = scrollY;

  if (calm) {
    glass.append(pane);
    document.body.append(glass);
    pane.scrollTop = top;
    return { glass, ready: Promise.resolve(), leave: () => animate(glass, { opacity: 0 }, { duration: 0.15 }).then(() => {}) };
  }

  const { shards, spokes, rims, hairs } = w < 640 ? breakGlass(w, h, from, 5, 1) : breakGlass(w, h, from, 6, 2);
  const pieces = shards.map(({ points }, i) => {
    const holder = document.createElement("div");
    holder.style.transformOrigin = `${from[0]}px ${from[1]}px`;
    holder.style.clipPath = `polygon(${points.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(",")})`;
    holder.append(i ? pane.cloneNode(true) : pane);
    return holder;
  });
  const lines = document.createElementNS(SVG, "svg");
  lines.setAttribute("width", String(w));
  lines.setAttribute("height", String(h));
  // Each crack is a dark line with a thin bright one beside it, the way an edge of glass catches light.
  const draw = (cracks: Point[][], strength: number) => cracks.flatMap((points) =>
    ([["20 18 15", 0.5, 1.5, 1], ["255 255 255", 0.9, 0.9, 0]] as const).map(([rgb, alpha, width, shift]) => {
      const line = document.createElementNS(SVG, "polyline");
      line.setAttribute("points", points.map(([x, y]) => `${(x + shift).toFixed(1)},${(y + shift).toFixed(1)}`).join(" "));
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", `rgb(${rgb} / ${alpha * strength})`);
      line.setAttribute("stroke-width", String(width * strength));
      line.setAttribute("pathLength", "1");
      line.style.strokeDasharray = "1";
      line.style.strokeDashoffset = "1";
      lines.append(line);
      return line;
    }));
  const first = draw(spokes, 1), then = [...draw(rims, 0.8), ...draw(hairs, 0.55)];
  glass.append(...pieces, lines);
  document.body.append(glass);
  glass.querySelectorAll(".glass-pane").forEach((p) => { p.scrollTop = top; });
  const spread = (set: SVGElement[], duration: number, delay = 0) => animate(set, { strokeDashoffset: [1, 0] }, { duration, delay, ease: "easeOut" });
  const ready = Promise.all([spread(first, CRACK), spread(then, CRACK * 0.55, CRACK * 0.45)]).then(() => {});

  const leave = async () => {
    void animate(lines, { opacity: 0 }, { duration: FALL * 0.35 });
    const last = Math.max(...shards.map((piece) => piece.band)) || 1;
    // Pieces stay solid while they part, then dissolve. Those nearest the press go first.
    await Promise.all(shards.map(({ drift: [dx, dy], band }, i) => {
      const far = Math.min(w, h) * (0.12 + 0.07 * band), wait = (band / last) * FALL * 0.18;
      return animate(pieces[i], {
        transform: ["translate(0px, 0px) rotate(0deg) scale(1)", `translate(${(dx * far).toFixed(1)}px, ${(dy * far + 30).toFixed(1)}px) rotate(${((i % 2 ? 1 : -1) * (7 - 2 * band)).toFixed(1)}deg) scale(0.9)`],
        opacity: [1, 1, 0],
      }, { duration: FALL - wait, delay: wait, ease: [0.35, 0, 0.7, 0.6], opacity: { times: [0, 0.55, 1], duration: FALL - wait, delay: wait } });
    }));
  };
  return { glass, ready, leave };
}

export function Glass({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [loading, start] = useTransition();
  const active = useRef<ReturnType<typeof crackedCopy> | null>(null);

  const go = useCallback<Go>((href, from, always) => {
    if (active.current && !always) return; // One at a time.
    if (active.current) {
      active.current.glass.remove();
      active.current = null;
    } else {
      try { active.current = crackedCopy(from ?? [innerWidth / 2, innerHeight / 2]); } catch { /* The effect is optional; the page change is not. */ }
    }
    start(() => router.push(href));
  }, [router]);

  useEffect(() => {
    const running = active.current;
    if (loading || !running) return;
    void running.ready.then(running.leave).catch(() => {}).finally(() => {
      running.glass.remove();
      if (active.current === running) active.current = null;
    });
  }, [loading, path]);

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => { active.current?.glass.remove(); active.current = null; }, GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    const note = (e: PointerEvent) => { pressed = [e.clientX, e.clientY]; };
    const clear = () => { active.current?.glass.remove(); active.current = null; };
    addEventListener("pointerdown", note, { passive: true });
    addEventListener("popstate", clear); // Back and forward stay instant.
    return () => { removeEventListener("pointerdown", note); removeEventListener("popstate", clear); };
  }, []);

  return <GoContext value={go}>{children}</GoContext>;
}

/** A link between the site's main pages. New tabs, downloads and the back button behave as usual. */
export function PageLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const go = useGlass();
  const path = usePathname();
  return (
    <Link
      {...props} href={href}
      onClick={(e) => { if (e.detail === 0) { const r = e.currentTarget.getBoundingClientRect(); pressed = [r.x + r.width / 2, r.y + r.height / 2]; } props.onClick?.(e); }}
      onNavigate={(e) => {
        if (href.split(/[?#]/)[0] === path) return;
        e.preventDefault();
        go(href, pressed ?? undefined);
      }}
    />
  );
}
