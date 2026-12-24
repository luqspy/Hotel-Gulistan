import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import { siteUrl } from "@/lib/env";
import { hotel } from "@/lib/hotel";
import "./globals.css";

const heading = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-heading" });
const body = Figtree({ subsets: ["latin", "latin-ext"], variable: "--font-body" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: `${hotel.name}, Dalgate, Srinagar`, template: `%s | ${hotel.name}` },
  description: "A small garden hotel on Old Gagribal Road in Dalgate, Srinagar. See rooms and prices, check your dates and book online.",
  openGraph: { type: "website", siteName: hotel.name, locale: "en_IN" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#ffe08a" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable}`} data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
