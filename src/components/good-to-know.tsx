import Link from "next/link";
import { getDb } from "@/db";
import type { RoomType } from "@/db/schema";
import { getExtras, typesOnSale } from "@/lib/catalogue";
import { rupees } from "@/lib/format";
import { CHILD_UNDER, hotel, NEXT_STAY } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";

const answers = (extras: { beddingPaise: number }, hall?: RoomType) => [
  ["When do I arrive and leave?", `Check in before ${hotel.latestArrival} and check out by ${hotel.checkOutBy}. If you're running late, call reception.`],
  ["How many people can share a room?", `Each room shows how many adults it sleeps, and how many children under ${CHILD_UNDER} can stay with them. Some rooms can take one more person with extra bedding, at ${rupees(extras.beddingPaise)} a night.`],
  ...(hall ? [["Can we book the dining hall?", `Yes. The ${hall.name} is ${rupees(hall.pricePaise)} for a day, with or without a room, and one booking has it for the whole day. Ask reception about food.`]] : []),
  ["Is there hot water?", "The bathrooms have their own water heaters."],
  ["How do I pay?", `Online, by UPI, card or netbanking. Pay in full when you book, or pay ${ADVANCE_PERCENT}% to reserve and the rest online or in cash on the day you arrive. Taxes are already in the price.`],
  ["Do I get anything for coming back?", `Yes. When you book here, we email you a code for ${NEXT_STAY.percent}% off your next stay.`],
];

export async function GoodToKnow() {
  const db = await getDb();
  const [extras, types] = await Promise.all([getExtras(db), typesOnSale(db)]);
  return (
    <section id="good-to-know" className="bg-sand py-16 md:py-24">
      <div className="shell">
        <h2 className="text-4xl md:text-5xl">Good to know</h2>
        <dl className="mt-10 grid gap-x-16 gap-y-9 md:grid-cols-2">
          {answers(extras, types.find((t) => t.hall)).map(([q, a]) => <div key={q}><dt className="font-display text-2xl">{q}</dt><dd className="mt-2 max-w-md">{a}</dd></div>)}
          <div>
            <dt className="font-display text-2xl">Can I change or cancel?</dt>
            <dd className="mt-2 max-w-md">Cancel 48 hours or more before check-in for a full refund. From 48 to 24 hours before, you get 50% back, and later than that 30%. Call reception with your booking reference. <Link className="link" href="/policies/cancellation">Read the policy</Link></dd>
          </div>
          <div>
            <dt className="font-display text-2xl">Something else?</dt>
            <dd className="mt-2 max-w-md">Ask about Wi-Fi, parking, winter heating or getting to Dal Lake <a className="link" href={hotel.whatsapp}>on WhatsApp</a> before you book.</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
