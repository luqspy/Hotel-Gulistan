import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { TaxCalculator } from "@/components/desk";
import { getDb } from "@/db";
import { getExtras } from "@/lib/catalogue";
import { addDays, daysOf, formatDate, isDate, today } from "@/lib/dates";
import { rupees } from "@/lib/format";
import { addUp, listSales, salesByDay, takingsOf, taxOf, unpriced, type Rates, type Takings } from "@/lib/sales";
import { requireStaff } from "@/lib/staff";
import { addSale, removeSale, saveTax } from "../../actions";

const monthName = (month: string, year = false) => new Intl.DateTimeFormat("en-IN", { month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
const none: Takings = { roomPaise: 0, hallPaise: 0 };

function Total({ title, note, takings, rates, main }: { title: string; note: string; takings: Takings; rates: Rates; main?: boolean }) {
  const all = takingsOf(takings);
  const tax = taxOf(takings, rates);
  const rows: [string, number][] = [["Rooms", takings.roomPaise], ["Dining hall and food", takings.hallPaise], ["Tax inside", tax], ["After tax", all - tax]];
  return (
    <section className={main ? "on-dark rounded-xl bg-ink p-5 text-ivory sm:p-7" : "panel"}>
      <h2 className="text-xl">{title}</h2>
      <p className={main ? "text-ivory/75" : "text-muted"}>{note}</p>
      <p className="mt-3 font-display text-4xl font-semibold">{rupees(all)}</p>
      <dl className={`mt-4 divide-y border-t ${main ? "divide-white/15 border-white/15" : "divide-line border-line"}`}>
        {rows.map(([label, paise]) => <div key={label} className="flex justify-between gap-4 py-2"><dt>{label}</dt><dd className="font-semibold tabular-nums">{rupees(paise)}</dd></div>)}
      </dl>
    </section>
  );
}

function Breakdown({ head, rows, rates }: { head: string; rows: { key: string; label: React.ReactNode; takings: Takings }[]; rates: Rates }) {
  const most = Math.max(1, ...rows.map((r) => takingsOf(r.takings)));
  const total = addUp(rows.map((r) => r.takings));
  const cell = "py-2 pl-4 text-right tabular-nums";
  return (
    <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label={`Sales by ${head.toLowerCase()}`}>
      <table className="w-full min-w-[34rem]">
        <thead><tr className="border-b border-line text-muted"><th scope="col" className="py-2 text-left font-normal">{head}</th><td className="w-1/4" /><th scope="col" className={`${cell} font-normal`}>Rooms</th><th scope="col" className={`${cell} font-normal`}>Hall and food</th><th scope="col" className={`${cell} font-normal`}>Tax inside</th><th scope="col" className={`${cell} font-normal`}>Sales</th></tr></thead>
        <tbody>
          {rows.map(({ key, label, takings }) => (
            <tr key={key} className="border-b border-line">
              <th scope="row" className="whitespace-nowrap py-2 text-left font-normal">{label}</th>
              <td className="pl-4" aria-hidden><span className="block h-2.5 rounded-r bg-gold-deep" style={{ width: `${(100 * takingsOf(takings)) / most}%` }} /></td>
              <td className={cell}>{rupees(takings.roomPaise)}</td><td className={cell}>{rupees(takings.hallPaise)}</td><td className={cell}>{rupees(taxOf(takings, rates))}</td><td className={`${cell} font-semibold`}>{rupees(takingsOf(takings))}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="font-semibold"><th scope="row" className="py-3 text-left">Total</th><td /><td className={cell}>{rupees(total.roomPaise)}</td><td className={cell}>{rupees(total.hallPaise)}</td><td className={cell}>{rupees(taxOf(total, rates))}</td><td className={cell}>{rupees(takingsOf(total))}</td></tr></tfoot>
      </table>
    </div>
  );
}

export default async function Sales({ searchParams }: PageProps<"/staff/sales">) {
  await requireStaff("manager");
  const asked = (await searchParams).day;
  const now = today();
  const day = isDate(asked) && asked <= now ? asked : now;
  const year = day.slice(0, 4);
  const month = day.slice(0, 7);
  const next = `${addDays(`${month}-28`, 4).slice(0, 7)}-01`;
  // Nights still to come aren't sales yet, so nothing after today is counted.
  const upTo = (last: string) => (last < now ? last : now);
  const monthEnd = upTo(addDays(next, -1));
  const yearEnd = upTo(`${year}-12-31`);
  const db = await getDb();
  const [found, extras, added, missing] = await Promise.all([salesByDay(db, `${year}-01-01`, yearEnd), getExtras(db), listSales(db, `${month}-01`, monthEnd), unpriced(db, `${month}-01`, monthEnd)]);
  const between = (from: string, to: string) => addUp([...found].filter(([d]) => d >= from && d <= to).map(([, t]) => t));
  const months = Array.from({ length: Number(yearEnd.slice(5, 7)) }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).reverse();
  const at = (d: string) => `/staff/sales?day=${d}`;
  const percent = (rate: number) => rate / 100;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div><h1 className="text-4xl">Sales and tax</h1><p className="mt-2 max-w-xl">A stay counts on each night the guest is here, whenever they pay. Nights still to come aren&apos;t counted.</p></div>
        <form className="flex items-end gap-3"><label className="font-semibold">Day<input key={day} className="field mt-1 font-normal" type="date" name="day" max={now} defaultValue={day} required /></label><button className="btn-plain">Show</button></form>
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-3">
        <Total main title="Sale of the day" note={day === now ? `${formatDate(day)}, today` : formatDate(day)} takings={found.get(day) ?? none} rates={extras} />
        <Total title="Sale of the month" note={`${monthName(month, true)}${month === now.slice(0, 7) ? ", so far" : ""}`} takings={between(`${month}-01`, monthEnd)} rates={extras} />
        <Total title="Sale of the year" note={`${year}${year === now.slice(0, 4) ? ", so far" : ""}`} takings={between(`${year}-01-01`, yearEnd)} rates={extras} />
      </div>
      {!extras.roomTax && !extras.hallTax && <p className="mt-4 font-semibold">Tax shows as ₹0 until you enter your rates below.</p>}

      {missing.length > 0 && (
        <section className="mt-6 rounded-xl bg-sand p-5 sm:p-7">
          <h2 className="text-xl">Bookings without a price</h2>
          <p className="mt-1 max-w-2xl">Staff added these without a price, so they aren&apos;t in the figures. Add what they brought in under &ldquo;Add a sale&rdquo;.</p>
          <ul className="mt-2 flex flex-wrap gap-x-6">{missing.map((b) => <li key={b.id}><Link className="tap link" href={`/staff/bookings/${b.id}`}>{b.guestName}, {formatDate(b.checkIn)}</Link></li>)}</ul>
        </section>
      )}

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
        <section className="panel">
          <h2 className="text-2xl">Your tax rates</h2>
          <p className="mt-1 text-muted">Your prices already include tax, so this works out how much of each sale is tax. Ask your accountant for the right rates.</p>
          <ActionForm key={`${extras.roomTax}-${extras.hallTax}`} action={saveTax} submit="Save rates" footerClass="sm:col-span-2" className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="font-semibold">Rooms (%)<input className="field mt-1 font-normal" type="number" name="room" min={0} max={100} step="0.01" defaultValue={percent(extras.roomTax)} required /></label>
            <label className="font-semibold">Dining hall and food (%)<input className="field mt-1 font-normal" type="number" name="hall" min={0} max={100} step="0.01" defaultValue={percent(extras.hallTax)} required /></label>
          </ActionForm>
        </section>
        <section className="panel">
          <h2 className="text-2xl">Tax calculator</h2>
          <p className="mb-4 mt-1 text-muted">For any amount. Nothing here is saved.</p>
          <TaxCalculator key={extras.roomTax} rate={percent(extras.roomTax)} />
        </section>
      </div>

      <section className="panel mt-5">
        <h2 className="text-2xl">{monthName(month, true)}, day by day</h2>
        <Breakdown head="Day" rates={extras} rows={daysOf({ checkIn: `${month}-01`, checkOut: addDays(monthEnd, 1) }).reverse().map((d) => ({ key: d, label: <Link className={d === day ? "font-semibold underline" : "hover:underline"} href={at(d)}>{formatDate(d)}</Link>, takings: found.get(d) ?? none }))} />
      </section>
      <section className="panel mt-5">
        <h2 className="text-2xl">{year}, month by month</h2>
        <Breakdown head="Month" rates={extras} rows={months.map((m) => ({ key: m, label: <Link className={m === month ? "font-semibold underline" : "hover:underline"} href={at(m === now.slice(0, 7) ? now : `${m}-01`)}>{monthName(m)}</Link>, takings: between(`${m}-01`, `${m}-31`) }))} />
        <p className="mt-3"><Link className="tap link" href={at(`${Number(year) - 1}-12-31`)}>See {Number(year) - 1}</Link></p>
      </section>

      <section className="panel mt-5">
        <h2 className="text-2xl">Add a sale</h2>
        <p className="mt-1 max-w-2xl text-muted">For money that isn&apos;t in a booking with a price, such as food, or a guest from a travel site.</p>
        <ActionForm key={added.length} action={addSale} submit="Add sale" footerClass="sm:col-span-2 lg:col-span-4" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="font-semibold">Day<input className="field mt-1 font-normal" type="date" name="day" max={now} defaultValue={day} required /></label>
          <label className="font-semibold">For<select className="field mt-1 font-normal" name="kind"><option value="room">Rooms</option><option value="hall">Dining hall and food</option></select></label>
          <label className="font-semibold">Amount (₹)<input className="field mt-1 font-normal" type="number" name="amount" min={1} step="0.01" required /></label>
          <label className="font-semibold">Note (optional)<input className="field mt-1 font-normal" name="note" maxLength={200} /></label>
        </ActionForm>
        {added.length > 0 && (
          <details className="mt-5">
            <summary className="link py-2">Added by hand in {monthName(month, true)} ({added.length})</summary>
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {added.map((s) => (
                <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1 py-3">
                  <p className="min-w-0 break-words"><strong>{rupees(s.amountPaise)}</strong> · {formatDate(s.day)} · {s.kind === "hall" ? "Dining hall and food" : "Rooms"}{s.note && ` · ${s.note}`}</p>
                  <ActionForm action={removeSale} plain submit="Remove" confirm={`Remove ${rupees(s.amountPaise)} on ${formatDate(s.day)} from the sales?`}><input type="hidden" name="id" value={s.id} /></ActionForm>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </>
  );
}
