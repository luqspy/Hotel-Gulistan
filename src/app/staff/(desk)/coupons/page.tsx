import { asc, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { bookings, coupons as couponTable, customers, type Coupon } from "@/db/schema";
import { formatDate, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { NEXT_STAY } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";
import { requireStaff } from "@/lib/staff";
import { deleteCoupon, saveCoupon } from "../../actions";

function CouponForm({ coupon: c }: { coupon?: Coupon }) {
  const amount = (paise?: number | null) => (paise ? paise / 100 : "");
  return (
    <ActionForm action={saveCoupon} submit={c ? "Save" : "Add coupon"} footerClass="sm:col-span-2" className="grid max-w-3xl items-end gap-5 py-5 sm:grid-cols-2">
      {c && <input type="hidden" name="id" value={c.id} />}
      <label className="font-semibold">Code<input className="field mt-1 font-normal uppercase" name="code" minLength={3} maxLength={30} defaultValue={c?.code} required /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="font-semibold">Discount<input className="field mt-1 font-normal" type="number" name="value" min={1} step="0.01" defaultValue={c && (c.kind === "fixed" ? c.value / 100 : c.value)} required /></label>
        <label className="font-semibold">Type<select className="field mt-1 font-normal" name="kind" defaultValue={c?.kind ?? "percent"}><option value="percent">% off</option><option value="fixed">₹ off</option></select></label>
      </div>
      <label className="font-semibold">Smallest stay total, ₹ (optional)<input className="field mt-1 font-normal" type="number" name="min" min={1} step="0.01" defaultValue={amount(c?.minPaise)} /></label>
      <label className="font-semibold">Largest discount, ₹ (optional)<input className="field mt-1 font-normal" type="number" name="maxDiscount" min={1} step="0.01" defaultValue={amount(c?.maxDiscountPaise)} /></label>
      <label className="font-semibold">Total uses (optional)<input className="field mt-1 font-normal" type="number" name="usageLimit" min={1} defaultValue={c?.usageLimit ?? ""} /></label>
      <label className="font-semibold">Uses for each guest (optional)<input className="field mt-1 font-normal" type="number" name="perCustomerLimit" min={1} defaultValue={c?.perCustomerLimit ?? ""} /></label>
      <label className="font-semibold">Last day to use it (optional)<input className="field mt-1 font-normal" type="date" name="expiresOn" defaultValue={c?.expiresOn ?? ""} /></label>
      <label className="flex min-h-12 items-center gap-3 font-semibold"><input type="checkbox" name="active" defaultChecked={c?.active ?? true} className="size-5" />Switched on</label>
    </ActionForm>
  );
}

export default async function Coupons() {
  await requireStaff("manager");
  const db = await getDb();
  const [coupons, thanks, [sent], used] = await Promise.all([
    db.select().from(couponTable).where(isNull(couponTable.bookingId)).orderBy(asc(couponTable.code)),
    db.select({ coupon: couponTable, email: customers.email }).from(couponTable).innerJoin(customers, eq(couponTable.customerId, customers.id)).where(isNotNull(couponTable.bookingId)).orderBy(desc(couponTable.createdAt)).limit(100),
    db.select({ n: count() }).from(couponTable).where(isNotNull(couponTable.bookingId)),
    db.select({ id: bookings.couponId, n: count() }).from(bookings).where(eq(bookings.status, "confirmed")).groupBy(bookings.couponId),
  ]);
  const uses = new Map(used.map((u) => [u.id, u.n]));
  return (
    <>
      <h1 className="text-4xl">Coupons</h1>
      <p className="mt-3 max-w-xl">Guests enter a code at checkout. The {ADVANCE_PERCENT}% advance is worked out after the discount. A cancelled booking gives its use back.</p>
      <div className="mt-8 divide-y divide-line rounded-xl border border-line bg-white px-5 sm:px-7">
        {coupons.map((c) => (
          <details key={c.id}>
            <summary className="py-4 text-lg">
              <strong>{c.code}</strong> · {c.kind === "percent" ? `${c.value}%` : rupees(c.value)} off · used {plural(uses.get(c.id) ?? 0, "time")}{c.usageLimit ? ` of ${c.usageLimit}` : ""}
              {!c.active ? " · switched off" : c.expiresOn ? ` · ${c.expiresOn < today() ? "expired" : "until"} ${formatDate(c.expiresOn)}` : ""}
            </summary>
            <CouponForm coupon={c} />
            <ActionForm action={deleteCoupon} plain submit="Delete" confirm={`Delete ${c.code}? This can't be undone.`} className="pb-5"><input type="hidden" name="id" value={c.id} /></ActionForm>
          </details>
        ))}
        {!coupons.length && <p className="py-4">No coupons yet.</p>}
      </div>
      <section className="panel mt-5"><h2 className="text-2xl">Add a coupon</h2><CouponForm key={coupons.length} /></section>
      <section className="panel mt-5">
        <h2 className="text-2xl">Next-stay coupons</h2>
        <p className="mt-2 max-w-xl">Every guest who pays on the website gets one automatically: {NEXT_STAY.percent}% off, once, with the same email address, on a booking made within {NEXT_STAY.days} days of leaving. {plural(sent.n, "coupon")} sent so far.</p>
        {thanks.length > 0 && (
          <details className="mt-3">
            <summary className="link py-2">{sent.n > thanks.length ? `Show the latest ${thanks.length}` : "Show them"}</summary>
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {thanks.map(({ coupon: c, email }) => (
                <li key={c.id} className="flex flex-wrap justify-between gap-x-8 py-3">
                  <span className="min-w-0 break-words"><strong>{c.code}</strong> · <Link className="link" href={`/staff/bookings/${c.bookingId}`}>{email}</Link></span>
                  <span className="text-muted">{uses.get(c.id) ? "Used" : !c.active ? "Switched off, booking cancelled" : `${c.expiresOn! < today() ? "Expired" : "Until"} ${formatDate(c.expiresOn!)}`}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </>
  );
}
