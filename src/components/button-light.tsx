"use client";

import { useEffect } from "react";

const BUTTONS = ".btn, .btn-plain, .btn-light";
const SIZE = 0.4; // the light's radius, as a share of the button's long side
const EASE = 0.2; // how much of the way the light moves each 60th of a second

type Light = { x: number; y: number; on: number; toX: number; toY: number; toOn: number };

/** Where on the rim the light shines, and how wide. Blending the four sides by distance stops it jumping between them. */
function rim(x: number, y: number, w: number, h: number) {
  const px = x * w, py = y * h, soft = Math.max(1, Math.min(w, h) * 0.18);
  const sides = [[px, 0, py], [w - px, w, py], [py, px, 0], [h - py, px, h]];
  const near = Math.min(...sides.map(([distance]) => distance));
  let sum = 0, ax = 0, ay = 0;
  for (const [distance, sx, sy] of sides) {
    const k = Math.exp((near - distance) / soft);
    sum += k; ax += k * sx; ay += k * sy;
  }
  const ex = ax / sum - w / 2, ey = ay / sum - h / 2;
  const half = (Math.atan((Math.max(w, h) * SIZE * 0.6) / Math.max(1, Math.hypot(ex, ey))) * 180) / Math.PI;
  return { angle: (Math.atan2(ey, ex) * 180) / Math.PI + 90, half: Math.max(3, Math.min(70, half)) };
}

/**
 * A light inside every button that follows the pointer and catches the rim, after Originkit's Light Glass Button.
 * It only sets CSS variables, which btn-base in globals.css draws, so links and forms stay as they are.
 */
export function ButtonLight() {
  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const lights = new Map<HTMLElement, Light>();
    let frame = 0, last = 0, current: HTMLElement | null = null;

    function draw(now: number) {
      const k = 1 - Math.pow(1 - EASE, Math.min(0.05, last ? (now - last) / 1000 : 1 / 60) * 60); // the same speed on any screen
      last = now;
      for (const [el, l] of lights) {
        l.x += (l.toX - l.x) * k; l.y += (l.toY - l.y) * k; l.on += (l.toOn - l.on) * k;
        const gone = !el.isConnected || (l.toOn === 0 && l.on < 0.004);
        const w = el.offsetWidth, h = el.offsetHeight;
        const { angle, half } = rim(l.x, l.y, w, h);
        const out = Math.min(1, Math.max(Math.abs(l.x - 0.5), Math.abs(l.y - 0.5)) * 2);
        const set = (name: string, value: string) => el.style.setProperty(name, value);
        set("--lx", `${(l.x * 100).toFixed(1)}%`); set("--ly", `${(l.y * 100).toFixed(1)}%`); set("--lr", `${(Math.max(w, h) * SIZE).toFixed(0)}px`);
        set("--la", `${(angle - half).toFixed(1)}deg`); set("--lw", `${half.toFixed(1)}deg`);
        set("--lit", gone ? "0" : l.on.toFixed(3)); set("--edge", gone ? "0" : (l.on * out * out).toFixed(3));
        if (gone) lights.delete(el);
      }
      const still = [...lights.values()].every((l) => Math.abs(l.toX - l.x) + Math.abs(l.toY - l.y) + Math.abs(l.toOn - l.on) < 0.002);
      frame = still ? 0 : requestAnimationFrame(draw);
      if (still) last = 0;
    }
    const wake = () => { frame ||= requestAnimationFrame(draw); };

    function leave() {
      const light = current && lights.get(current);
      if (light) { light.toOn = 0; wake(); }
      current = null;
    }
    function move(e: PointerEvent) {
      if (e.pointerType === "touch" || calm.matches) return leave();
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(BUTTONS) ?? null;
      if (el !== current) leave();
      if (!el || (el as HTMLButtonElement).disabled) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      // It starts where the pointer came in, not where it last was.
      const light = lights.get(el) ?? { x, y, on: 0, toX: x, toY: y, toOn: 1 };
      Object.assign(light, { toX: x, toY: y, toOn: 1 });
      lights.set(el, light);
      current = el;
      wake();
    }

    addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(frame); removeEventListener("pointermove", move); document.documentElement.removeEventListener("pointerleave", leave); };
  }, []);
  return null;
}
