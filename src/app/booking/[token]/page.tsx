import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Page } from "@/components/site";
import { StaySummary } from "@/components/stay-summary";
import { getDb } from "@/db";
import { findByToken } from "@/lib/bookings";
import { hotel } from "@/lib/hotel";
import { paymentMode } from "@/lib/payments";
import { PayPanel } from "./pay-panel";

export const metadata: Metadata = { title: "Your booking", robots: { index: false, follow: false }, referrer: "no-referrer" };

const Phones = () => <>{hotel.phones.map((p, i) => <span key={p.href}>{i > 0 && " or "}<a className="link whitespace-nowrap" href={p.href}>{p.label}</a></span>)}</>;

export default async function BookingPage({ params }: PageProps<"/booking/[token]">) {
  const found = await findByToken(await getDb(), (await params).token);
  if (!found) notFound();
  const { booking: b, room } = found;
  const expires = b.holdExpiresAt?.getTime() ?? 0;
  const secondsLeft = Math.floor((expires - new Date().getTime()) / 1000);
  const mode = paymentMode();

  return (
    <Page>
      <div className="shell grid gap-12 py-12 md:grid-cols-[1.3fr_1fr] md:gap-16 md:py-16">
        <div>
          {b.status === "confirmed" && (
            <>
              <h1 className="text-4xl md:text-5xl">Your stay is booked</h1>
              <p className="mt-5 text-lg">Your booking reference is <strong className="whitespace-nowrap">{b.reference}</strong>.{b.email && <> We&apos;re sending a confirmation to {b.email}.</>}</p>
              <p className="mt-3">Please arrive before {hotel.latestArrival}. To change or cancel, call <Phones />.</p>
              <div className="mt-8"><a className="btn" href={hotel.maps}>Get directions</a></div>
            </>
          )}
          {b.status === "held" && secondsLeft > 0 && b.orderId && mode !== "off" && (
            <>
              <h1 className="text-4xl md:text-5xl">Pay to confirm your room</h1>
              <p className="mt-5 text-lg">
                It&apos;s held for you until{" "}
                <strong>{new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: hotel.timeZone }).format(expires)}</strong> Srinagar time.
              </p>
              <PayPanel
                token={b.token} orderId={b.orderId} amountPaise={b.totalPaise} mode={mode} secondsLeft={secondsLeft}
                razorpayKey={process.env.RAZORPAY_KEY_ID ?? ""}
                description={`${room.name}, ${b.reference}`} prefill={{ name: b.guestName, email: b.email ?? "", contact: b.phone ?? "" }}
              />
            </>
          )}
          {b.status === "held" && (secondsLeft <= 0 || !b.orderId || mode === "off") && (
            <>
              <h1 className="text-4xl md:text-5xl">This room is no longer held</h1>
              <p className="mt-5 text-lg">If you haven&apos;t paid, nothing was charged. You can search again.</p>
              <p className="mt-3">If you did pay, this page will update once the payment reaches us. Questions? Call <Phones />.</p>
              <div className="mt-8"><Link className="btn" href="/book">Search again</Link></div>
            </>
          )}
          {b.status === "needs_refund" && (
            <>
              <h1 className="text-4xl md:text-5xl">We couldn&apos;t confirm your room</h1>
              <p className="mt-5 text-lg">Your payment reached us after the room had gone to another guest. We&apos;re sorry. Reception will refund you in full.</p>
              <p className="mt-3">Quote reference <strong>{b.reference}</strong> if you call <Phones />.</p>
            </>
          )}
          {b.status === "cancelled" && (
            <>
              <h1 className="text-4xl md:text-5xl">This booking is cancelled</h1>
              <p className="mt-5 text-lg">
                {b.refundStatus === "done" ? "Your refund has been sent to the way you paid. Your bank decides how soon it appears."
                  : b.refundStatus ? "Your refund is being processed." : "It no longer reserves a room."}
              </p>
              <p className="mt-3">Reference {b.reference}. Questions? Call <Phones />.</p>
            </>
          )}
        </div>
        <aside className="self-start rounded-xl bg-sky p-6">
          <StaySummary roomName={room.name} rooms={b.rooms} guests={b.guests} checkIn={b.checkIn} checkOut={b.checkOut} totalPaise={b.totalPaise} />
        </aside>
      </div>
    </Page>
  );
}
