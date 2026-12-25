import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Page } from "@/components/site";
import { getDb } from "@/db";
import { findRoom, isFree } from "@/lib/bookings";
import { paymentsReady } from "@/lib/payments";
import { robotCheckOn } from "@/lib/robot-check";
import { priceStay } from "@/lib/pricing";
import { readStay, stayQuery } from "@/lib/stay-params";
import { Checkout } from "./checkout";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

export default async function CheckoutPage({ params, searchParams }: PageProps<"/rooms/[number]/book">) {
  const db = await getDb();
  const room = await findRoom(db, (await params).number);
  if (!room) notFound();
  const query = await searchParams;
  const { stay, problem } = readStay(query);
  const back = `/rooms/${room.number}?${stayQuery(stay)}`;
  if (problem || stay.guests > room.maxGuests || !(await isFree(db, room.id, stay))) redirect(`${back}#dates`);

  return (
    <Page>
      <div className="shell py-12">
        <Link className="link" href={`${back}#dates`}>Change dates or room</Link>
        <h1 className="mt-5 text-4xl md:text-5xl">Your details</h1>
        <Checkout
          room={{ id: room.id, title: `Room ${room.number}, ${room.name}` }} stay={stay}
          startPlan={query.plan === "advance" ? "advance" : "full"} payable={paymentsReady()} siteKey={robotCheckOn() ? process.env.TURNSTILE_SITE_KEY : undefined} startPrice={priceStay(room.pricePaise, stay)}
        />
      </div>
    </Page>
  );
}
