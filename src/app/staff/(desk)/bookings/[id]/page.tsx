import { and, count, desc, eq, ne } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { auditLog, bookings, type Payment } from "@/db/schema";
import { findById } from "@/lib/bookings";
import { channelName } from "@/lib/channels";
import { formatDate, nightsBetween } from "@/lib/dates";
import { busyRooms } from "@/lib/catalogue";
import { bookingStates, listRooms } from "@/lib/desk";
import { formatMoment, plural, rupees } from "@/lib/format";
import { REFUND_SHARES, refundOf, refundShare, shareOf } from "@/lib/refunds";
import { lineTotal } from "@/lib/pricing";
import { roomDetails, roomLabel } from "@/lib/rooms";
import { can, requireStaff } from "@/lib/staff";
import { methods, paymentStatus } from "@/lib/status";
import { cancel, changeRoom, editDetails, refund, removePayment, takePayment } from "../../../actions";

const kinds = { full: "Full payment", advance: "Advance", balance: "Balance" };
const said: Record<Payment["status"], string> = {
  created: "not paid", paid: "received", refund_due: "to refund", refund_pending: "refund being processed by Razorpay", refund_failed: "refund failed", refunded: "refunded", void: "entered by mistake, removed",
};

const Id = ({ value }: { value: string }) => <input type="hidden" name="id" value={value} />;

export default async function BookingPage({ params }: PageProps<"/staff/bookings/[id]">) {
  const me = await requireStaff();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const db = await getDb();
  const found = await findById(db, id.data);
  if (!found || found.booking.source === "closure") notFound();
  const { booking: b, rooms, payments, paidPaise, balancePaise, nextCoupon } = found;
  const manager = can(me, "manager");
  const [history, [others]] = await Promise.all([
    db.select().from(auditLog).where(eq(auditLog.bookingId, b.id)).orderBy(desc(auditLog.at)).limit(50),
    b.customerId ? db.select({ n: count() }).from(bookings).where(and(eq(bookings.customerId, b.customerId), eq(bookings.status, "confirmed"), ne(bookings.id, b.id))) : [{ n: 0 }],
  ]);
  const nights = nightsBetween(b.checkIn, b.checkOut);
  const [allRooms, busy] = b.status === "confirmed" ? await Promise.all([listRooms(db), busyRooms(db, b)]) : [[], new Set<string>()];
  const spare = allRooms.filter((r) => !r.hall && !busy.has(r.id));
  const movable = rooms.filter((r) => !r.hall);
  const confirmed = b.status === "confirmed";
  const state = b.status === "held" && b.holdExpiresAt! <= new Date() ? "expired" : b.status;
  const rows: [string, React.ReactNode][] = [
    [rooms.length > 1 ? "Rooms" : rooms[0].hall ? "Hall" : "Room", <ul key="rooms">{rooms.map((r) => <li key={r.id}><strong>{r.hall ? r.name : r.number}</strong>{!r.hall && ` ${r.name}`}{roomDetails(r) && `, ${roomDetails(r)}`}</li>)}</ul>],
    ["Check-in", formatDate(b.checkIn)],
    ["Check-out", `${formatDate(b.checkOut)} (${plural(nights, "night")})`],
    ["Guests", b.guests || "Not recorded"],
    ["Phone", b.phone && <a className="link" href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}>{b.phone}</a>],
    ["Email", b.email && <a className="link break-all" href={`mailto:${b.email}`}>{b.email}</a>],
    ["Other bookings", others.n > 0 && <Link className="link" href={`/staff/bookings?q=${encodeURIComponent(b.email ?? "")}`}>{others.n}</Link>],
    ["Notes", b.notes],
    ["Booked", b.source === "import" ? "Copied from the 2026 spreadsheet" : `${formatMoment(b.createdAt)}, ${b.source === "web" ? "on the website" : b.source === "channel" ? `on ${channelName(b.channel)}` : "by staff"}`],
    [`${channelName(b.channel)} number`, b.channelReference],
    ["Next-stay coupon", nextCoupon && `${nextCoupon.code}, ${nextCoupon.value}% off${nextCoupon.active ? `, until ${formatDate(nextCoupon.expiresOn!)}` : ", switched off"}`],
    ["Cancelled", b.cancelledAt && formatMoment(b.cancelledAt)],
  ];
  const money: [string, string, boolean?][] = [
    ...(b.source === "web" ? rooms.filter((r) => r.roomPaise > 0).map((r) => [roomLabel(r), rupees(lineTotal(r, r))] as [string, string]) : []),
    ...(b.discountPaise ? [["Before discount", rupees(b.subtotalPaise)], [`Coupon ${b.couponCode}`, `−${rupees(b.discountPaise)}`]] as [string, string][] : []),
    ["Total", b.totalPaise ? rupees(b.totalPaise) : "No price recorded"],
    [payments.some((p) => p.status.startsWith("refund")) ? "Paid, less refunds" : "Paid", rupees(paidPaise)],
    ...(confirmed && b.totalPaise ? [["Still owed", rupees(balancePaise), true] as [string, string, boolean]] : []),
  ];
  // The hotel's rule comes first. A manager can still choose another amount.
  const rule = refundShare(b.checkIn, b.cancelledAt ?? new Date());
  const shares = [rule, ...REFUND_SHARES.filter((s) => s !== rule)];
  const shareName = (s: number) => (s === 100 ? "in full" : `${s}%`) + (s === rule ? ", the policy" : "");
  const paid = payments.filter((p) => p.status === "paid");
  const back = (s: number) => rupees(paid.reduce((n, p) => n + shareOf(p.amountPaise, s), 0));
  const listed = payments.filter((p) => p.status !== "created" || p.failure);

  return (
    <>
      <Link className="link" href="/staff/bookings">All bookings</Link>
      <h1 className="mt-4 break-words text-4xl">{b.guestName}</h1>
      <p className="mt-2"><strong>{b.reference}</strong> · {bookingStates[state]} · {paymentStatus(found)}</p>

      <div className="mt-8 grid items-start gap-5 xl:grid-cols-2">
        <section className="panel">
          <h2 className="text-2xl">Stay and guest</h2>
          <dl className="mt-3 divide-y divide-line border-y border-line">
            {rows.filter(([, v]) => v || v === 0).map(([k, v]) => <div key={k} className="grid grid-cols-[8rem_1fr] gap-4 py-2"><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}
          </dl>
          {confirmed && (
            <details className="mt-6">
              <summary className="link py-2">Change guest details</summary>
              <ActionForm action={editDetails} submit="Save" footerClass="sm:col-span-2" className="mt-3 grid gap-4 sm:grid-cols-2">
                <Id value={b.id} />
                <label className="font-semibold">Guest name<input className="field mt-1 font-normal" name="guestName" defaultValue={b.guestName} minLength={2} maxLength={100} required /></label>
                <label className="font-semibold">Phone<input className="field mt-1 font-normal" type="tel" name="phone" defaultValue={b.phone ?? ""} maxLength={25} /></label>
                <label className="font-semibold">Guests<input className="field mt-1 font-normal" type="number" name="guests" min={1} max={20} defaultValue={b.guests || undefined} required /></label>
                <label className="font-semibold sm:col-span-2">Notes<textarea className="field mt-1 font-normal" name="notes" rows={3} maxLength={500} defaultValue={b.notes ?? ""} /></label>
                <p className="text-muted sm:col-span-2">To change the dates, the hall or bedding, cancel this booking and add a new one.</p>
              </ActionForm>
            </details>
          )}
          {confirmed && movable.length > 0 && (
            <details className="mt-2">
              <summary className="link py-2">Move to another room</summary>
              <p className="mt-2 text-muted">Only rooms free for the whole stay are listed. The price stays the same.</p>
              {spare.length ? movable.map((r) => (
                <ActionForm key={r.roomId} action={changeRoom} submit="Move" className="mt-3 flex flex-wrap items-end gap-4">
                  <Id value={r.id} />
                  <label className="font-semibold">From {r.number} to<select className="field mt-1 font-normal" name="roomId">{spare.map((s) => <option key={s.id} value={s.id}>{s.number} · {s.name}</option>)}</select></label>
                </ActionForm>
              )) : <p className="mt-2 font-semibold">No other room is free for these dates.</p>}
            </details>
          )}
        </section>

        <section className="panel">
          <h2 className="text-2xl">Money</h2>
          {b.source === "channel" && <p className="mt-2 font-semibold">The guest may have paid {channelName(b.channel)} already. Check there before you ask for money.</p>}
          <dl className="mt-3 divide-y divide-line border-y border-line">
            {money.map(([k, v, strong]) => <div key={k} className={`flex justify-between gap-4 py-2 ${strong ? "font-semibold" : ""}`}><dt className={strong ? "" : "text-muted"}>{k}</dt><dd className="tabular-nums">{v}</dd></div>)}
          </dl>

          {listed.length > 0 && (
            <ul className="mt-6 space-y-4">
              {listed.map((p) => {
                const owed = ["refund_due", "refund_failed"].includes(p.status) || (p.status === "paid" && b.status === "cancelled");
                const desk = p.method !== "razorpay";
                const kept = p.status === "paid";
                const refunding = p.status.startsWith("refund");
                const part = refunding && refundOf(p) < p.amountPaise ? `${rupees(refundOf(p))} ` : "";
                return (
                  <li key={p.id}>
                    <p className="font-semibold">{kinds[p.kind]} {rupees(p.amountPaise)}, {part}{desk && refunding && owed ? "to hand back" : said[p.status]}</p>
                    <p className="break-words text-muted">{methods[p.method]} · {formatMoment(p.paidAt ?? p.createdAt)}{(p.paymentId ?? p.note) && ` · ${p.paymentId ?? p.note}`}</p>
                    {p.status === "created" && p.failure && <p className="text-muted">Last attempt failed: {p.failure}</p>}
                    {manager && owed && (kept ? shares : [null]).map((s) => {
                      const amount = rupees(s ? shareOf(p.amountPaise, s) : refundOf(p));
                      const label = s ? ` (${shareName(s)})` : "";
                      return (
                        <ActionForm key={s} action={refund} plain submit={desk ? `Mark ${amount} as handed back${label}` : `Refund ${amount}${label}`} confirm={desk ? `Have you given ${b.guestName} ${amount}? This only records it.` : `Refund ${amount} to ${b.guestName}? This can't be undone.`}>
                          <Id value={p.id} />{s && <input type="hidden" name="share" value={s} />}
                        </ActionForm>
                      );
                    })}
                    {manager && desk && confirmed && p.status === "paid" && (
                      <ActionForm action={removePayment} plain submit="Remove, entered by mistake" confirm={`Remove this ${rupees(p.amountPaise)} payment from the booking?`}><Id value={p.id} /></ActionForm>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {confirmed && b.totalPaise > 0 && balancePaise > 0 && (
            <ActionForm key={balancePaise} action={takePayment} submit="Record payment" footerClass="sm:col-span-2" className="mt-8 grid gap-4 rounded-lg bg-sand p-5 sm:grid-cols-2">
              <h3 className="text-xl sm:col-span-2">Money taken at the desk</h3>
              <Id value={b.id} />
              <label className="font-semibold">Amount (₹)<input className="field mt-1 font-normal" type="number" name="amount" min={1} max={balancePaise / 100} step="0.01" defaultValue={balancePaise / 100} required /></label>
              <label className="font-semibold">Paid by<select className="field mt-1 font-normal" name="method"><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank">Bank transfer</option></select></label>
              <label className="font-semibold sm:col-span-2">Reference (optional)<input className="field mt-1 font-normal" name="note" maxLength={100} /></label>
            </ActionForm>
          )}
        </section>
      </div>

      {confirmed && (
        <section className="panel mt-5">
          <h2 className="text-2xl">Cancel this booking</h2>
          {b.source === "channel" && <p className="mt-2 max-w-xl font-semibold">Cancel it on {channelName(b.channel)} instead, and it goes from here by itself. Cancelling only here leaves the guest with a booking.</p>}
          <p className="mt-2 max-w-xl">{rooms.length > 1 ? "All the rooms go" : "The room goes"} back on sale{b.email ? " and the guest gets an email" : ""}. {paidPaise > 0 && `Cancelled now, the policy gives back ${back(rule)}${rule === 100 ? ", everything paid" : `, ${rule}% of what was paid`}.${manager ? "" : " Only a manager can send a refund."}`}</p>
          <div className="mt-4 flex flex-wrap gap-x-8 gap-y-3">
            {manager && paidPaise > 0 && shares.map((s) => <ActionForm key={s} action={cancel} plain submit={`Cancel and refund ${back(s)} (${shareName(s)})`} confirm={`Cancel ${b.guestName}'s booking and refund ${back(s)}? This can't be undone.`}><Id value={b.id} /><input type="hidden" name="share" value={s} /></ActionForm>)}
            <ActionForm action={cancel} plain submit={paidPaise > 0 ? "Cancel without refund" : "Cancel booking"} confirm={`Cancel ${b.guestName}'s booking${paidPaise > 0 ? " without a refund" : ""}? This can't be undone.`}><Id value={b.id} /></ActionForm>
          </div>
        </section>
      )}

      {history.length > 0 && (
        <section className="panel mt-5">
          <h2 className="text-2xl">What staff did</h2>
          <ul className="mt-3 space-y-2">{history.map((h) => <li key={h.id} className="break-words"><strong>{h.staffName}</strong> · {h.action}{h.detail && `: ${h.detail}`} <span className="text-muted">{formatMoment(h.at)}</span></li>)}</ul>
        </section>
      )}
    </>
  );
}
