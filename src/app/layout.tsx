import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Figtree } from "next/font/google";
import { siteUrl } from "@/lib/env";
import { hotel } from "@/lib/hotel";
import { ButtonLight } from "@/components/button-light";
import { ShikaraPageTransition } from "@/components/shikara-page-transition";
import "./globals.css";

const heading = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-heading" });
const body = Figtree({ subsets: ["latin", "latin-ext"], variable: "--font-body" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: `${hotel.name}, Dalgate, Srinagar`, template: `%s | ${hotel.name}` },
  description: "A small garden hotel on Old Gagribal Road in Dalgate, Srinagar. See rooms and prices, check your dates and book online.",
  openGraph: { type: "website", siteName: hotel.name, locale: "en_IN" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#faf7f0" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable}`} data-scroll-behavior="smooth">
      <body><ShikaraPageTransition>{children}</ShikaraPageTransition><ButtonLight /></body>
    </html>
  );
}
