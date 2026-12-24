import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/site";
import { HOLD_MINUTES, hotel } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";

// The hotel's owner should confirm these before launch.
const phones = hotel.phones.map((p) => p.label).join(" or ");
const policies: Record<string, { title: string; sections: [string, string][] }> = {
  cancellation: {
    title: "Cancellations and refunds",
    sections: [
      ["To cancel or change a booking", `Call reception on ${phones} with your booking reference. Reception will tell you what refund applies before cancelling.`],
      ["How refunds are paid", "Refunds go back to the card, UPI account or bank you paid with. Your bank decides how soon the money appears."],
      ["If we can't give you the room", "If a payment reaches us after the room has gone to someone else, we refund it in full."],
    ],
  },
  terms: {
    title: "Booking terms",
    sections: [
      ["Prices", "Prices are in Indian rupees for the whole room and include taxes."],
      ["Book now or reserve now", `Book now means you pay the full amount today. Reserve now means you pay ${ADVANCE_PERCENT}% of the total today, after any coupon, and the rest later from your booking page.`],
      ["When a booking is confirmed", `We hold your room for ${HOLD_MINUTES} minutes while you pay. The booking is confirmed once your payment or advance goes through and you see a booking reference marked as booked or reserved.`],
      ["Arriving", `Please arrive before ${hotel.latestArrival}. If you will be later, call reception.`],
      ["Your room", "You book a particular room by its number."],
    ],
  },
  privacy: {
    title: "Privacy",
    sections: [
      ["What we collect", "Your name, email, phone number, stay dates and any note you add. We use them to manage your booking and contact you about it."],
      ["Who processes it", "Razorpay handles payments and Resend delivers our emails. Card and bank details go straight to Razorpay and never reach us."],
      ["Cookies", "We set a cookie to keep you signed in to your bookings, and none for advertising or tracking. Razorpay may set its own when you open the payment window."],
      ...(process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ? [["The map", "The map on our home page comes from Google. It loads when you scroll near it, and Google may then receive your IP address and set its own cookies."] as [string, string]] : []),
      ["Your details", `To see, correct or delete your details, call reception on ${phones}.`],
    ],
  },
};

export const generateStaticParams = () => Object.keys(policies).map((slug) => ({ slug }));

export async function generateMetadata({ params }: PageProps<"/policies/[slug]">): Promise<Metadata> {
  return { title: policies[(await params).slug]?.title };
}

export default async function Policy({ params }: PageProps<"/policies/[slug]">) {
  const { slug } = await params;
  if (!Object.hasOwn(policies, slug)) notFound();
  const { title, sections } = policies[slug];
  return (
    <Page>
      <article className="shell py-14 md:py-20">
        <h1 className="text-4xl md:text-5xl">{title}</h1>
        {sections.map(([heading, text]) => (
          <section key={heading} className="mt-9 max-w-2xl"><h2 className="text-2xl">{heading}</h2><p className="mt-2">{text}</p></section>
        ))}
      </article>
    </Page>
  );
}
