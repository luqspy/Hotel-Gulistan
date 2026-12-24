"use client";

import { hotel } from "@/lib/hotel";

export default function ErrorPage() {
  return (
    <main className="shell py-24">
      <h1 className="text-4xl md:text-5xl">Something went wrong on our side</h1>
      <p className="mt-5 text-lg">Please try again, or book by phone: <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.</p>
      <button className="btn mt-8" onClick={() => location.reload()}>Try again</button>
    </main>
  );
}
