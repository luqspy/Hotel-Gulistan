import { formatDate, nightsBetween } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import type { Price } from "@/lib/pricing";

export type Line = [label: string, value: string];
type Props = { title: string; guests: number; checkIn: string; checkOut: string; price: Price; couponCode?: string | null; after?: Line[] };

export function StaySummary({ title, guests, checkIn, checkOut, price, couponCode, after = [] }: Props) {
  const nights = nightsBetween(checkIn, checkOut);
  const rows: Line[] = [
    ["Check-in", formatDate(checkIn)],
    ["Check-out", formatDate(checkOut)],
    ["Stay", `${plural(nights, "night")}, ${plural(guests, "guest")}`],
    ...(price.discountPaise
      ? [["Room price", rupees(price.subtotalPaise)] as Line, [`Coupon ${couponCode}`, `−${rupees(price.discountPaise)}`] as Line]
      : []),
  ];
  return (
    <>
      <h2 className="text-2xl">{title}</h2>
      <dl className="mt-4 divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>
        ))}
        <div className="flex justify-between gap-4 py-4 text-xl font-semibold"><dt>Total<span className="block text-base font-normal text-muted">Taxes included</span></dt><dd>{rupees(price.totalPaise)}</dd></div>
        {after.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 py-3 font-semibold"><dt>{k}</dt><dd className="text-right">{v}</dd></div>
        ))}
      </dl>
    </>
  );
}
