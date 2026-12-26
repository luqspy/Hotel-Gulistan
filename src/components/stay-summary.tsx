import { formatDate, nightsBetween } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import type { Price } from "@/lib/pricing";

export type Line = [label: string, value: string];
/** `paise` is for the whole stay. 0 when staff agreed one price for everything. */
export type RoomSummary = { key: string; name: string; detail: string; paise: number };
type Props = { title: string; rooms: RoomSummary[]; checkIn: string; checkOut: string; price: Price; couponCode?: string | null; after?: Line[] };

export function StaySummary({ title, rooms, checkIn, checkOut, price, couponCode, after = [] }: Props) {
  const rows: Line[] = [["Check-in", formatDate(checkIn)], ["Check-out", `${formatDate(checkOut)}, ${plural(nightsBetween(checkIn, checkOut), "night")}`]];
  const row = "flex justify-between gap-4 py-3";
  return (
    <>
      <h2 className="text-2xl">{title}</h2>
      <dl className="mt-4 divide-y divide-line">
        {rows.map(([k, v]) => <div key={k} className={row}><dt className="text-muted">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}
        {rooms.map((r) => (
          <div key={r.key} className={row}><dt><span className="font-semibold">{r.name}</span>{r.detail && <span className="block text-muted">{r.detail}</span>}</dt><dd className="tabular-nums">{r.paise > 0 && rupees(r.paise)}</dd></div>
        ))}
        {price.discountPaise > 0 && <div className={row}><dt>Coupon {couponCode}</dt><dd className="tabular-nums">−{rupees(price.discountPaise)}</dd></div>}
        <div className="flex justify-between gap-4 py-4 text-xl font-semibold"><dt>Total<span className="block text-base font-normal text-muted">Taxes included</span></dt><dd>{rupees(price.totalPaise)}</dd></div>
        {after.map(([k, v]) => <div key={k} className={`${row} font-semibold`}><dt>{k}</dt><dd className="text-right">{v}</dd></div>)}
      </dl>
    </>
  );
}
