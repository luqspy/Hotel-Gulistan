import { and, asc, count, desc, eq, gte, inArray, lt, notInArray, sql } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { bookings, emails, payments, rooms, type Booking, type Payment } from "@/db/schema";
import { paidSoFar, paymentsFor } from "@/lib/bookings";
import { formatDate, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { requireStaff } from "@/lib/staff";
import { cancel, refund, retryEmails } from "../actions";

type Row = { booking: Booking; room: string; payments: Payment[] };

const kinds = { full: "Full payment", advance: "Advance", balance: "Balance" };
const states = { created: "", paid: "paid", refund_due: "to refund", refund_pending: "refund being processed by Razorpay", refund_failed: "refund failed", refunded: "refunded" };

function BookingRow({ booking: b, room, payments }: Row) {
  const paid = paidSoFar(payments);
  const balance = b.status === "confirmed" ? b.totalPaise - paid : 0;
  const status = { held: "Waiting for payment", expired: "Not confirmed", cancelled: "Cancelled", confirmed: b.source === "staff" ? "Added by staff" : balance > 0 ? "Reserved" : "Paid in full" }[b.status];
  return (
    <li className="grid gap-x-8 gap-y-2 py-5 md:grid-cols-[1.1fr_1.2fr_1.2fr]">
      <div>
        <p className="font-semibold">{formatDate(b.checkIn)} to {formatDate(b.checkOut)}</p>
        <p>{room}, {plural(b.guests, "guest")}</p>
      </div>
      <div className="min-w-0 break-words">
        <p className="font-semibold">{b.guestName}</p>
        <p>{b.phone && <a className="link" href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}>{b.phone}</a>} {b.email}</p>
        {b.notes && <p className="text-muted">{b.notes}</p>}
      </div>
      <div>
        <p><strong>{b.reference}</strong> · {status}</p>
        {b.source === "web" && <p>Total {rupees(b.totalPaise)}{b.couponCode && ` with ${b.couponCode}`}{balance > 0 && <strong>, {rupees(balance)} still to pay</strong>}</p>}
        {payments.filter((p) => p.paidAt).map((p) => (
          <div key={p.id}>
            <p className="text-muted">{kinds[p.kind]} {rupees(p.amountPaise)}, {states[p.status]}</p>
            {(["refund_due", "refund_failed"].includes(p.status) || (p.status === "paid" && b.status === "cancelled")) && (
              <ActionForm action={refund} plain submit={`Refund ${rupees(p.amountPaise)}`} confirm={`Refund ${rupees(p.amountPaise)} to ${b.guestName}? This can't be undone.`}>
                <input type="hidden" name="id" value={p.id} />
              </ActionForm>
            )}
          </div>
        ))}
        {b.status === "confirmed" && paid > 0 && (
          <ActionForm action={cancel} plain submit="Cancel and refund" confirm={`Cancel ${b.guestName}'s booking and refund ${rupees(paid)}? This can't be undone.`}>
            <input type="hidden" name="id" value={b.id} /><input type="hidden" name="refund" value="yes" />
          </ActionForm>
        )}
        {b.status === "confirmed" && (
          <ActionForm action={cancel} plain submit={paid > 0 ? "Cancel without refund" : "Cancel"} confirm={`Cancel ${b.guestName}'s booking${paid > 0 ? " without a refund" : ""}?`}>
            <input type="hidden" name="id" value={b.id} />
          </ActionForm>
        )}
      </div>
    </li>
  );
}

function List({ title, rows, empty }: { title: string; rows: Row[]; empty?: string }) {
  if (!rows.length && !empty) return null;
  return (
    <section className="mt-10">
      <h2 className="text-2xl">{title}</h2>
      {rows.length ? <ul className="mt-2 divide-y divide-line">{rows.map((r) => <BookingRow key={r.booking.id} {...r} />)}</ul> : <p className="mt-2">{empty}</p>}
    </section>
  );
}

export default async function Desk() {
  await requireStaff();
  const db = await getDb();
  const query = () => db.select({ booking: bookings, room: sql<string>`${rooms.number} || ' · ' || ${rooms.name}` }).from(bookings).innerJoin(rooms, eq(bookings.roomId, rooms.id)).$dynamic();
  const owing = db.select({ id: payments.bookingId }).from(payments).where(inArray(payments.status, ["refund_due", "refund_pending", "refund_failed"]));
  const [refunds, current, past, cancelled, [unsent]] = await Promise.all([
    query().where(inArray(bookings.id, owing)).orderBy(asc(bookings.createdAt)),
    query().where(and(eq(bookings.status, "confirmed"), gte(bookings.checkOut, today()))).orderBy(asc(bookings.checkIn)).limit(300),
    query().where(and(eq(bookings.status, "confirmed"), lt(bookings.checkOut, today()))).orderBy(desc(bookings.checkIn)).limit(50),
    query().where(and(eq(bookings.status, "cancelled"), notInArray(bookings.id, owing))).orderBy(desc(bookings.cancelledAt)).limit(50),
    db.select({ n: count() }).from(emails).where(inArray(emails.status, ["pending", "failed"])),
  ]);
  const paid = await paymentsFor(db, [...refunds, ...current, ...past, ...cancelled].map((r) => r.booking.id));
  const withPayments = (rows: Omit<Row, "payments">[]): Row[] => rows.map((r) => ({ ...r, payments: paid.filter((p) => p.bookingId === r.booking.id) }));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl">Bookings</h1>
        <Link className="btn" href="/staff/new">Add a booking</Link>
      </div>
      {unsent.n > 0 && (
        <form action={retryEmails} className="mt-6 rounded-lg bg-butter p-4">
          <strong>{plural(unsent.n, "email")} not sent.</strong> <button className="link ml-2">Try sending again</button>
        </form>
      )}
      <List title="Refunds to settle" rows={withPayments(refunds)} />
      <List title="Staying now and arriving" rows={withPayments(current)} empty="No upcoming bookings yet." />
      <List title="Recently cancelled" rows={withPayments(cancelled)} />
      <List title="Past stays" rows={withPayments(past)} />
    </>
  );
}
