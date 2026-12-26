import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Page } from "@/components/site";
import { StaySummary, type Line } from "@/components/stay-summary";
import { getDb } from "@/db";
import { openBooking } from "@/lib/access";
import { currentCustomer } from "@/lib/customer";
import { receivedPayments } from "@/lib/pdf";
import { refundOf } from "@/lib/refunds";
import { rupees } from "@/lib/format";
import { hotel } from "@/lib/hotel";
import { paymentsReady, testKeys } from "@/lib/payments";
import { cartText } from "@/lib/cart";
import { formatDate, nightsBetween } from "@/lib/dates";
import { nightTotal } from "@/lib/pricing";
import { roomDetails, roomNames } from "@/lib/rooms";
import { signOut } from "../../account/actions";
import { PayPanel } from "./pay-panel";

export const metadata: Metadata = { title: "Your booking", robots: { index: false, follow: false }, referrer: "no-referrer" };

const Phones = () => <>{hotel.phones.map((p, i) => <span key={p.href}>{i > 0 && " or "}<a className="link whitespace-nowrap" href={p.href}>{p.label}</a></span>)}</>;

export default async function BookingPage({ params }: PageProps<"/booking/[token]">) {
  const db = await getDb();
  const { token } = await params;
  const found = await openBooking(db, token);
  if (!found) {
    // Someone else's booking and one that doesn't exist look the same.
    if (await currentCustomer(db)) notFound();
    redirect(`/account/login?next=${encodeURIComponent(`/booking/${token}`)}`);
  }
  const { booking: b, rooms, nextCoupon, payments, paidPaise, balancePaise } = found;
  const expires = b.holdExpiresAt?.getTime() ?? 0;
  const secondsLeft = Math.floor((expires - new Date().getTime()) / 1000);
  const ready = paymentsReady();
  const title = roomNames(rooms);
  const room = rooms.length > 1 ? "rooms" : "room";
  const nights = nightsBetween(b.checkIn, b.checkOut);
  const first = payments.find((p) => p.kind !== "balance");
  const payable = b.status === "held" && secondsLeft > 0 && first && ready;
  const owed = payments.filter((p) => ["refund_due", "refund_pending", "refund_failed"].includes(p.status));
  const sent = payments.filter((p) => p.status === "refunded");
  const refunded = sent.length > 0;
  const sum = (list: typeof payments) => rupees(list.reduce((n, p) => n + refundOf(p), 0));
  const received = receivedPayments(payments);
  const lost = b.status === "expired" && (owed.length > 0 || refunded);
  const shared = {
    token: b.token, testMode: testKeys(), razorpayKey: process.env.RAZORPAY_KEY_ID ?? "", description: `${title}, ${b.reference}`,
    cart: cartText({ ...b, rooms: rooms.map((r) => ({ slug: r.slug, adults: r.adults ?? 2, children: r.children ?? 0, bedding: r.bedding, dining: r.dining })) }),
    prefill: { name: b.guestName, email: b.email ?? "", contact: b.phone ?? "" },
  };
  const lines: Line[] =
    b.status === "confirmed" && b.source === "web" ? [["Paid", rupees(paidPaise)], ...(balancePaise ? [["Still to pay", rupees(balancePaise)] as Line] : [])]
      : b.status === "held" && first ? [["To pay today", rupees(first.amountPaise)], ...(b.totalPaise > first.amountPaise ? [["To pay later", rupees(b.totalPaise - first.amountPaise)] as Line] : [])]
        : [];

  return (
    <Page>
      <div className="shell grid gap-12 py-12 md:grid-cols-[1.3fr_1fr] md:gap-16 md:py-16">
        <div className="flex flex-col items-start">
          {b.status === "confirmed" && (
            <>
              <h1 className="text-4xl md:text-5xl">{balancePaise > 0 ? `Your ${room} ${rooms.length > 1 ? "are" : "is"} reserved` : "Your stay is booked"}</h1>
              <p className="mt-5 text-lg">Your booking reference is <strong className="whitespace-nowrap">{b.reference}</strong>.{b.email && <> We&apos;re sending a confirmation to {b.email}.</>}</p>
              {balancePaise > 0 && (
                <section aria-labelledby="balance" className="mt-8 self-stretch border-y border-line py-7">
                  <h2 id="balance" className="text-2xl">{rupees(balancePaise)} left to pay</h2>
                  <p className="mt-2 max-w-lg">Your {rupees(paidPaise)} advance is paid and the {room} {rooms.length > 1 ? "are" : "is"} yours. You can pay the rest here, or in cash at the hotel on the day you arrive.</p>
                  {!ready ? <p className="mt-3">Online payment isn&apos;t available right now. Please call <Phones />.</p>
                    : <PayPanel {...shared} amountPaise={balancePaise} failure={payments.find((p) => p.kind === "balance" && p.status === "created" && p.failure)?.failure} />}
                </section>
              )}
              {owed.length > 0 && <p className="mt-6 font-semibold">We received an extra payment of {sum(owed)}. Reception will refund it in full.</p>}
              <p className="mt-6">Please arrive before {hotel.latestArrival} and check out by {hotel.checkOutBy}. To change or cancel, call <Phones /> and quote your reference. See the <Link className="link" href="/policies/cancellation">cancellation policy</Link>.</p>
              <div className="mt-8"><a className={balancePaise > 0 ? "btn-plain" : "btn"} href={hotel.maps}>Get directions</a></div>
            </>
          )}
          {payable && (
            <>
              <h1 className="text-4xl md:text-5xl">{b.plan === "advance" ? `Pay the advance to reserve your ${room}` : `Pay to confirm your ${room}`}</h1>
              <p className="mt-5 text-lg">
                {rooms.length > 1 ? "They are" : "It is"} held for you until{" "}
                <strong>{new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: hotel.timeZone }).format(expires)}</strong> Srinagar time.
              </p>
              <PayPanel {...shared} orderId={first.orderId ?? undefined} failure={first.failure} amountPaise={first.amountPaise} secondsLeft={secondsLeft} />
            </>
          )}
          {["held", "expired"].includes(b.status) && !payable && !lost && (
            <>
              <h1 className="text-4xl md:text-5xl">{rooms.length > 1 ? "These rooms are" : "This room is"} no longer held</h1>
              <p className="mt-5 text-lg">If you haven&apos;t paid, nothing was charged. You can search again.</p>
              <p className="mt-3">If you did pay, this page will update once the payment reaches us. Questions? Call <Phones />.</p>
              <div className="mt-8"><Link className="btn" href="/rooms">Search again</Link></div>
            </>
          )}
          {lost && (
            <>
              <h1 className="text-4xl md:text-5xl">We couldn&apos;t confirm your booking</h1>
              <p className="mt-5 text-lg">We received your payment, but by then we could no longer keep the booking. We&apos;re sorry. {owed.length ? "Reception will refund you in full." : "We have refunded you in full."}</p>
              <p className="mt-3">Quote reference <strong>{b.reference}</strong> if you call <Phones />.</p>
            </>
          )}
          {b.status === "confirmed" && nextCoupon?.active && (
            <section aria-labelledby="next-stay" className="mt-10 self-stretch bg-sand p-6">
              <h2 id="next-stay" className="text-2xl">{nextCoupon.value}% off your next stay</h2>
              <p className="mt-2">Use the code <strong className="select-all whitespace-nowrap">{nextCoupon.code}</strong> in the cart, with this same email address. It works once, on a booking made by {formatDate(nextCoupon.expiresOn!)}. It stops working if this booking is cancelled.</p>
            </section>
          )}
          {received.length > 0 && (
            <section aria-labelledby="documents" className="mt-10 self-stretch border-t border-line pt-7">
              <h2 id="documents" className="text-2xl">Your documents</h2>
              <ul className="mt-2">
                {b.status === "confirmed" && <li><a className="tap link" href={`/booking/${b.token}/confirmation.pdf`} download>{balancePaise > 0 ? "Reservation" : "Booking"} confirmation (PDF)</a></li>}
                {received.map((p, i) => <li key={p.id}><a className="tap link" href={`/booking/${b.token}/receipt-${i + 1}.pdf`} download>Receipt for {rupees(p.amountPaise)}{p.kind === "advance" ? " advance" : p.kind === "balance" ? " balance" : ""} (PDF)</a></li>)}
              </ul>
            </section>
          )}
          {b.status === "cancelled" && (
            <>
              <h1 className="text-4xl md:text-5xl">This booking is cancelled</h1>
              <p className="mt-5 text-lg">
                {owed.length ? `Your refund of ${sum(owed)} is being processed.`
                  : refunded ? `We have refunded ${sum(sent)}. If you paid online, your bank decides how soon it appears.` : `It no longer reserves ${rooms.length > 1 ? "any rooms" : "a room"}.`}
              </p>
              <p className="mt-3">Reference {b.reference}. Questions? Call <Phones />.</p>
            </>
          )}
          <form action={signOut} className="mt-10 text-muted">On a shared computer? <button className="link">Sign out</button> so nobody else can open this booking here.</form>
        </div>
        <aside className="self-start bg-sand p-6">
          <StaySummary title={title} rooms={rooms.map((r) => ({ key: r.id, name: r.name, detail: roomDetails(r), paise: nightTotal(r) * nights }))} checkIn={b.checkIn} checkOut={b.checkOut} price={b} couponCode={b.couponCode} after={lines} />
        </aside>
      </div>
    </Page>
  );
}
