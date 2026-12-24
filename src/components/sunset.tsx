"use client";

import { LazyMotion, domAnimation, useReducedMotion, useScroll, useTransform } from "motion/react";
import * as m from "motion/react-m";
import Image from "next/image";
import { useRef } from "react";
import houseDusk from "@/assets/hero/house-dusk.webp";
import houseGold from "@/assets/hero/house-gold.webp";
import lake from "@/assets/hero/lake-night.jpg";
import skyDusk from "@/assets/hero/sky-dusk.jpg";
import skyGold from "@/assets/hero/sky-gold.jpg";

type Props = { hero: React.ReactNode; sunset: React.ReactNode; dusk: React.ReactNode; night: React.ReactNode };

const ratio = houseGold.width / houseGold.height;
// The stage always covers the screen, so all the layers stay lined up at any shape of window.
const stage = {
  width: `max(100cqw, ${(100 * ratio).toFixed(2)}cqh)`, aspectRatio: String(ratio),
  left: `calc((100cqw - max(100cqw, ${(100 * ratio).toFixed(2)}cqh)) * var(--x))`,
  top: `calc((100cqh - max(100cqh, ${(100 / ratio).toFixed(2)}cqw)) * 0.35)`,
};
const sizes = `max(100vw, ${Math.round(100 * ratio)}vh)`;

/**
 * Golden hour, sunset, then Dal Lake at night. The light follows the page: it changes as each part of
 * the story arrives, whatever the screen size. Only opacity and transforms move.
 */
export function Sunset({ hero, sunset, dusk, night }: Props) {
  const still = useReducedMotion();
  const sunsetRef = useRef<HTMLDivElement>(null);
  const duskRef = useRef<HTMLDivElement>(null);
  const nightRef = useRef<HTMLDivElement>(null);
  // 0 while the hero fills the screen, 1 when the sunset text has settled near the top.
  const { scrollYProgress: down } = useScroll({ target: sunsetRef, offset: ["start end", "start 5%"] });
  const { scrollYProgress: photos } = useScroll({ target: duskRef, offset: ["start 80%", "start 20%"] });
  const { scrollYProgress: dark } = useScroll({ target: nightRef, offset: ["start end", "start 10%"] });

  const toDusk = useTransform(down, [0.08, 0.75], [0, 1]);
  const sunY = useTransform(down, [0, 1], ["0%", "66%"]);
  const sunGlow = useTransform(down, [0, 0.25, 0.85, 1], [0.75, 1, 1, 0.55]);
  const skyY = useTransform(down, [0, 1], ["0%", "-1.5%"]);
  const houseY = useTransform(down, [0, 1], ["0%", "1.5%"]);
  const toNight = useTransform(dark, [0.05, 0.85], [0, 1]);
  const lakeScale = useTransform(dark, [0, 1], [1.08, 1]);
  // Shading behind the words: light over the sunset, stronger behind the photographs, light again over the lake.
  const readable = useTransform([down, photos, dark], ([a, b, c]: number[]) => (0.12 * a + 0.43 * b) * (1 - c * 0.7));

  return (
    <LazyMotion features={domAnimation} strict>
      <div className="on-dark relative isolate bg-shade text-ivory">
        <div aria-hidden className="sticky top-0 -z-10 h-lvh overflow-hidden [--x:0.24] [container-type:size] sm:[--x:0.5]">
          <div className="absolute" style={stage}>
            <m.div className="absolute inset-0 scale-[1.04]" style={still ? undefined : { y: skyY }}>
              <Image src={skyGold} alt="" fill sizes={sizes} loading="eager" fetchPriority="high" decoding="sync" className="object-fill" />
              <m.div className="absolute inset-0" style={{ opacity: toDusk }}>
                <Image src={skyDusk} alt="" fill sizes={sizes} loading="eager" fetchPriority="low" className="object-fill" />
              </m.div>
            </m.div>
            {/* The sun sits between the sky and the house, so it sets behind the roof. */}
            <m.div className="absolute left-[14%] top-[-16%] aspect-square w-[46%]" style={still ? { opacity: sunGlow } : { opacity: sunGlow, y: sunY }}>
              <div className="size-full bg-[radial-gradient(circle,#fffaea_0,#fff0c4_4.5%,rgb(255_214_130/0.8)_7%,rgb(255_184_92/0.45)_15%,rgb(255_150_66/0.2)_30%,rgb(240_110_50/0.07)_48%,transparent_68%)]" />
            </m.div>
            <m.div className="absolute inset-0 origin-bottom scale-[1.04]" style={still ? undefined : { y: houseY }}>
              <Image src={houseGold} alt="" fill sizes={sizes} loading="eager" fetchPriority="high" decoding="sync" className="object-fill" />
              <m.div className="absolute inset-0" style={{ opacity: toDusk }}>
                <Image src={houseDusk} alt="" fill sizes={sizes} loading="eager" fetchPriority="low" className="object-fill" />
              </m.div>
            </m.div>
          </div>
          <m.div className="absolute inset-0" style={still ? { opacity: toNight } : { opacity: toNight, scale: lakeScale }}>
            <Image src={lake} alt="" fill sizes="max(100vw, 150vh)" loading="eager" fetchPriority="low" className="object-cover object-[52%_50%]" />
          </m.div>
          <div className="absolute inset-x-0 bottom-0 h-3/5 bg-linear-to-t from-shade/80 via-shade/40 to-transparent" />
          <m.div className="absolute inset-0 bg-shade" style={{ opacity: readable }} />
        </div>
        <div className="-mt-[100lvh]">
          {hero}
          <div ref={sunsetRef}>{sunset}</div>
          <div ref={duskRef}>{dusk}</div>
          <div ref={nightRef}>{night}</div>
        </div>
      </div>
    </LazyMotion>
  );
}
