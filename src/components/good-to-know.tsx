import Link from "next/link";
import { getDb } from "@/db";
import { getExtras } from "@/lib/catalogue";
import { rupees } from "@/lib/format";
import { CHILD_UNDER, hotel, NEXT_STAY } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";

const answers = (extras: { diningPaise: number; beddingPaise: number }) => [
  ["When do I arrive and leave?", `Check in before ${hotel.latestArrival} and check out by ${hotel.checkOutBy}. If you're running late, call reception.`],
  ["How many people can share a room?", `Each room shows how many adults it sleeps, and how many children under ${CHILD_UNDER} can stay with them. Some rooms can take one more person with extra bedding, at ${rupees(extras.beddingPaise)} a night.`],
  ["Is food included?", `Dining is optional. Choose it in the cart for each room, at ${rupees(extras.diningPaise)} a night. Ask reception about the meals.`],
  ["Is there hot water?", "The bathrooms have their own water heaters."],
  ["How do I pay?", `Online, by UPI, card or netbanking. Pay in full when you book, or pay ${ADVANCE_PERCENT}% to reserve and the rest online or in cash on the day you arrive. Taxes are already in the price.`],
  ["Do I get anything for coming back?", `Yes. When you book here, we email you a code for ${NEXT_STAY.percent}% off your next stay.`],
];

export async function GoodToKnow() {
  const extras = await getExtras(await getDb());
  return (
    <section id="good-to-know" className="bg-sand py-16 md:py-24">
      <div className="shell">
        <h2 className="text-4xl md:text-5xl">Good to know</h2>
        <dl className="mt-10 grid gap-x-16 gap-y-9 md:grid-cols-2">
          {answers(extras).map(([q, a]) => <div key={q}><dt className="font-display text-2xl">{q}</dt><dd className="mt-2 max-w-md">{a}</dd></div>)}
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
