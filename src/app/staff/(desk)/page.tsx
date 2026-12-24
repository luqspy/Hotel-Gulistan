import { and, asc, count, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { bookings, emails, roomTypes, type Booking } from "@/db/schema";
import { formatDate, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { requireStaff } from "@/lib/staff";
import { cancel, retryEmails } from "../actions";

type Row = { booking: Booking; room: string };

function BookingRow({ booking: b, room }: Row) {
  const canRefund = b.paymentId && (!b.refundStatus || b.refundStatus === "failed");
  return (
    <li className="grid gap-x-8 gap-y-2 py-5 md:grid-cols-[1.1fr_1.3fr_1fr]">
      <div>
        <p className="font-bold">{formatDate(b.checkIn)} to {formatDate(b.checkOut)}</p>
        <p>{room}{b.rooms > 1 ? ` × ${b.rooms}` : ""}, {plural(b.guests, "guest")}</p>
      </div>
      <div className="min-w-0 break-words">
        <p className="font-bold">{b.guestName}</p>
        <p>{b.phone && <a className="link" href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}>{b.phone}</a>} {b.email}</p>
        {b.notes && <p className="text-muted">{b.notes}</p>}
      </div>
      <div>
        <p><strong>{b.reference}</strong> · {b.source === "staff" ? "Added by staff" : `${rupees(b.totalPaise)} online`}</p>
        {b.status === "cancelled" && <p>Cancelled{b.refundStatus === "done" ? ", refunded" : b.refundStatus === "failed" ? ", refund failed" : b.refundStatus === "pending" ? ", refund in progress: check Razorpay" : ""}</p>}
        {canRefund && (
          <ActionForm action={cancel} plain submit={b.status === "confirmed" ? "Cancel and refund" : `Refund ${rupees(b.totalPaise)}`} confirm={`Refund ${rupees(b.totalPaise)} to ${b.guestName}? This can't be undone.`}>
            <input type="hidden" name="id" value={b.id} /><input type="hidden" name="refund" value="yes" />
          </ActionForm>
        )}
        {b.status === "confirmed" && (
          <ActionForm action={cancel} plain submit={b.paymentId ? "Cancel without refund" : "Cancel"} confirm={`Cancel ${b.guestName}'s booking${b.paymentId ? " without a refund" : ""}?`}>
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
  const query = () => db.select({ booking: bookings, room: roomTypes.name }).from(bookings).innerJoin(roomTypes, eq(bookings.roomTypeId, roomTypes.id)).$dynamic();
  const attention = or(eq(bookings.status, "needs_refund"), and(eq(bookings.status, "cancelled"), inArray(bookings.refundStatus, ["failed", "pending"])));
  const [refunds, current, past, cancelled, [unsent]] = await Promise.all([
    query().where(attention).orderBy(asc(bookings.createdAt)),
    query().where(and(eq(bookings.status, "confirmed"), gte(bookings.checkOut, today()))).orderBy(asc(bookings.checkIn)).limit(300),
    query().where(and(eq(bookings.status, "confirmed"), lt(bookings.checkOut, today()))).orderBy(desc(bookings.checkIn)).limit(50),
    query().where(eq(bookings.status, "cancelled")).orderBy(desc(bookings.cancelledAt)).limit(50),
    db.select({ n: count() }).from(emails).where(inArray(emails.status, ["pending", "failed"])),
  ]);
  const settled = cancelled.filter((r) => !["failed", "pending"].includes(r.booking.refundStatus ?? ""));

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
      <List title="Refunds to settle" rows={refunds} />
      <List title="Staying now and arriving" rows={current} empty="No upcoming bookings yet." />
      <List title="Recently cancelled" rows={settled} />
      <List title="Past stays" rows={past} />
    </>
  );
}
