import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageLink } from "@/components/glass";
import { Page } from "@/components/site";
import { getDb } from "@/db";
import { bookingsOf, paidSoFar } from "@/lib/bookings";
import { currentCustomer } from "@/lib/customer";
import { formatDate, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { paymentStatus } from "@/lib/status";
import { signOut } from "./actions";

export const dynamic = "force-dynamic"; // Never built ahead: it depends on who is signed in.
export const metadata: Metadata = { title: "My bookings", robots: { index: false } };

type Row = Awaited<ReturnType<typeof bookingsOf>>[number];

function List({ title, rows }: { title: string; rows: Row[] }) {
  if (!rows.length) return null;
  return (
    <section className="mt-10">
      <h2 className="text-2xl">{title}</h2>
      <ul className="mt-3 divide-y divide-line border-y border-line">
        {rows.map(({ booking: b, room, payments }) => {
          const balance = b.status === "confirmed" ? b.totalPaise - paidSoFar(payments) : 0;
          return (
            <li key={b.id} className="grid gap-x-8 gap-y-3 py-6 sm:grid-cols-[1.4fr_1fr_auto] sm:items-center">
              <div>
                <h3 className="text-xl">{formatDate(b.checkIn)} to {formatDate(b.checkOut)}</h3>
                <p className="mt-1">Room {room.number}, {room.name}, {plural(b.guests, "guest")}</p>
                <p className="text-muted">{b.reference}</p>
              </div>
              <p>
                <strong>{b.status === "held" ? "Waiting for payment" : b.status === "cancelled" ? "Cancelled" : b.status === "expired" ? "Not confirmed" : balance > 0 ? "Reserved" : "Booked"}</strong>
                <span className="block">{balance > 0 ? `${rupees(balance)} left to pay` : b.status === "held" ? `Total ${rupees(b.totalPaise)}` : paymentStatus({ booking: b, payments })}</span>
              </p>
              <PageLink className={balance > 0 || b.status === "held" ? "btn" : "btn-plain"} href={`/booking/${b.token}`}>
                {balance > 0 || b.status === "held" ? "View and pay" : "View"}<span className="sr-only"> booking {b.reference}</span>
              </PageLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default async function Account() {
  const db = await getDb();
  const customer = await currentCustomer(db);
  if (!customer) redirect("/account/login");
  const now = new Date();
  const rows = (await bookingsOf(db, customer.id)).filter((r) => r.booking.status !== "held" || r.booking.holdExpiresAt! > now);
  const live = rows.filter((r) => ["held", "confirmed"].includes(r.booking.status));
  return (
    <Page>
      <div className="shell min-h-[60vh] py-12 md:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><h1 className="text-4xl md:text-5xl">My bookings</h1><p className="mt-2 break-all text-muted">{customer.email}</p></div>
          <form action={signOut}><button className="link">Sign out</button></form>
        </div>
        {!rows.length && <p className="mt-8 text-lg">You have no bookings yet. <Link className="link" href="/rooms">See our rooms</Link></p>}
        <List title="Coming up" rows={live.filter((r) => r.booking.checkOut >= today()).reverse()} />
        <List title="Past stays" rows={live.filter((r) => r.booking.checkOut < today())} />
        <List title="Cancelled or not confirmed" rows={rows.filter((r) => !live.includes(r))} />
      </div>
    </Page>
  );
}
