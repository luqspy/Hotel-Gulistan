"use client";

import { LazyMotion, domAnimation, useScroll, useTransform } from "motion/react";
import * as m from "motion/react-m";

/** Clear over the golden sky with dark lettering, then charcoal with light lettering as the sun goes down. */
export function HomeHeader({ children }: { children: React.ReactNode }) {
  const { scrollY } = useScroll();
  const backgroundColor = useTransform(scrollY, [60, 260], ["rgba(35, 33, 30, 0)", "rgba(35, 33, 30, 0.94)"]);
  const color = useTransform(scrollY, [110, 210], ["#23211e", "#faf7f0"]);
  return (
    <LazyMotion features={domAnimation} strict>
      <m.header className="fixed inset-x-0 top-0 z-20" style={{ backgroundColor, color }}>{children}</m.header>
    </LazyMotion>
  );
}
