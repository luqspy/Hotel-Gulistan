import Link from "next/link";
import { rupees } from "@/lib/format";
import { EXTRA_BEDDING_PAISE, hotel } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";

const answers = [
  ["When do I arrive and leave?", `Check in before ${hotel.latestArrival} and check out by ${hotel.checkOutBy}. If you're running late, call reception.`],
  ["More than two people?", `Every room sleeps two. For more, ask reception before you book and we'll provide extra bedding, at ${rupees(EXTRA_BEDDING_PAISE)} a night for each one.`],
  ["Is breakfast included?", "Ask reception before you book."],
  ["Is there hot water?", "The bathrooms have their own water heaters."],
  ["How do I pay?", `Online, by UPI, card or netbanking. Pay in full when you book, or pay ${ADVANCE_PERCENT}% to reserve and the rest online or in cash on the day you arrive. Taxes are already in the price.`],
];

export function GoodToKnow() {
  return (
    <section id="good-to-know" className="bg-sand py-16 md:py-24">
      <div className="shell">
        <h2 className="text-4xl md:text-5xl">Good to know</h2>
        <dl className="mt-10 grid gap-x-16 gap-y-9 md:grid-cols-2">
          {answers.map(([q, a]) => <div key={q}><dt className="font-display text-2xl">{q}</dt><dd className="mt-2 max-w-md">{a}</dd></div>)}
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
