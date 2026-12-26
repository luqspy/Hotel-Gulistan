import { asc, count, eq, inArray, isNotNull } from "drizzle-orm";
import Link from "next/link";
import { BookingFilters } from "@/components/booking-filters";
import { getDb } from "@/db";
import { bookings, channelBookings, emails, payments } from "@/db/schema";
import { formatDate, today } from "@/lib/dates";
import { listRooms, snapshot } from "@/lib/desk";
import { plural, rupees } from "@/lib/format";
import { refundOf } from "@/lib/refunds";
import { guestText, roomNumbers } from "@/lib/rooms";
import { addUp, salesByDay, takingsOf } from "@/lib/sales";
import { can, requireStaff } from "@/lib/staff";
import { retryEmails } from "../actions";

type Coming = Awaited<ReturnType<typeof snapshot>>["arrivals"];

function Figures({ title, items, link }: { title: string; items: [label: string, value: string | number, note?: string][]; link?: React.ReactNode }) {
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6"><h2 className="text-2xl">{title}</h2>{link}</div>
      <dl className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] overflow-hidden rounded-xl border border-line bg-white">
        {items.map(([label, value, note]) => (
          <div key={label} className="flex flex-col p-5 shadow-[0_0_0_0.5px_var(--color-line)]">
            <dt className="text-muted">{label}</dt>
            <dd className="font-display text-3xl font-semibold">{value}</dd>
            {note && <dd className="mt-1 text-muted">{note}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}

function Coming({ title, rows, date, empty }: { title: string; rows: Coming; date: "checkIn" | "checkOut"; empty: string }) {
  return (
    <section className="panel">
      <h2 className="text-2xl">{title}</h2>
      {!rows.length && <p className="mt-3">{empty}</p>}
      <ul className="mt-3 divide-y divide-line">
        {rows.map(({ booking: b, rooms, paidPaise }) => (
          <li key={b.id} className="flex items-start justify-between gap-4 py-3">
            <div className="min-w-0">
              <Link className="link break-words" href={`/staff/bookings/${b.id}`}>{b.guestName}</Link>
              <p>{roomNumbers(rooms)}, {guestText(b.guests)}</p>
              {b.totalPaise > paidPaise && <p className="font-semibold">{rupees(b.totalPaise - paidPaise)} to collect</p>}
            </div>
            <p className="shrink-0 text-right">{b[date] === today() ? <strong>Today</strong> : formatDate(b[date])}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function Dashboard() {
  const me = await requireStaff();
  const db = await getDb();
  const manager = can(me, "manager");
  const day = today();
  const [now, owed, [unsent], allRooms, sold, [clashes]] = await Promise.all([
    snapshot(db),
    db.select({ payment: payments, booking: bookings }).from(payments).innerJoin(bookings, eq(payments.bookingId, bookings.id))
      .where(inArray(payments.status, ["refund_due", "refund_pending", "refund_failed"])).orderBy(asc(payments.createdAt)).limit(100),
    db.select({ n: count() }).from(emails).where(inArray(emails.status, ["pending", "failed"])),
    listRooms(db),
    manager ? salesByDay(db, `${day.slice(0, 4)}-01-01`, day) : null,
    db.select({ n: count() }).from(channelBookings).where(isNotNull(channelBookings.problem)),
  ]);
  const sum = (period: string) => takingsOf(addUp([...sold!].filter(([d]) => d.startsWith(period)).map(([, t]) => t)));
  const states = { refund_due: "to refund", refund_failed: "refund failed", refund_pending: "being processed by Razorpay" } as Record<string, string>;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl">{formatDate(today())}</h1>
        <Link className="btn" href="/staff/new">Add a booking</Link>
      </div>

      {clashes.n > 0 && (
        <p className="mt-6 rounded-xl bg-sand p-5"><strong className="text-danger">{plural(clashes.n, "travel site booking")} to check.</strong> {manager ? <Link className="link ml-2" href="/staff/channels">See what is wrong</Link> : "Tell a manager now."}</p>
      )}
      {unsent.n > 0 && (
        <form action={retryEmails} className="mt-6 rounded-xl bg-sand p-5">
          <strong>{plural(unsent.n, "email")} not sent.</strong> <button className="link ml-2">Try sending again</button>
        </form>
      )}
      {owed.length > 0 && (
        <section className="mt-6 rounded-xl bg-sand p-5">
          <h2 className="text-xl">Refunds to settle</h2>
          <ul className="mt-2">{owed.map(({ payment: p, booking: b }) => <li key={p.id}><Link className="tap link" href={`/staff/bookings/${b.id}`}>{b.reference}</Link> · {b.guestName} · {rupees(refundOf(p))}, {p.method === "razorpay" ? states[p.status] : "to hand back"}</li>)}</ul>
        </section>
      )}

      <Figures title="Rooms tonight" items={[
        ["Total rooms", now.rooms], ["Available", now.available], ["Occupied", now.occupied, "Guests already staying"], ["Reserved", now.reserved, "Arriving today"],
        ...now.halls.map((h) => [h.name, h.free ? "Free" : "Booked", "Today"] as [string, string, string]),
        ...(now.closed ? [["Closed", now.closed, "For repairs, or not on the website"] as [string, number, string]] : []),
      ]} />

      {sold && (
        <Figures title="Sales" items={[
          ["Today", rupees(takingsOf(sold.get(day) ?? { roomPaise: 0, hallPaise: 0 }))], ["This month", rupees(sum(day.slice(0, 7)))], ["This year", rupees(sum(day.slice(0, 4)))],
        ]} link={<Link className="tap link" href="/staff/sales">Sales and tax</Link>} />
      )}

      <div className="mt-6 grid items-start gap-5 md:grid-cols-2">
        <Coming title={`Checking in, next ${now.daysAhead} days`} rows={now.arrivals} date="checkIn" empty="Nobody is due to arrive." />
        <Coming title={`Checking out, next ${now.daysAhead} days`} rows={now.departures} date="checkOut" empty="Nobody is due to leave." />
      </div>

      <Figures title="All time" items={[
        ["Total bookings", now.bookings, "Confirmed and cancelled"], ["Cancelled", now.cancelled],
        ["Outstanding payments", rupees(now.owedPaise), "On confirmed bookings"],
        ...(manager ? [["Total revenue", rupees(now.revenuePaise), "Money received and kept"] as [string, string, string]] : []),
      ]} />

      {manager && (
        <section className="panel mt-6" id="parameters">
          <h2 className="text-2xl">Parameters for Excel export</h2>
          <p className="mt-2 max-w-xl">Leave a box empty to include everything. The file holds guests&apos; contact details, so keep it safe.</p>
          <form action="/staff/export" className="mt-4 grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <BookingFilters rooms={allRooms} />
            <button className="btn">Download Excel file</button>
          </form>
        </section>
      )}
    </>
  );
}
