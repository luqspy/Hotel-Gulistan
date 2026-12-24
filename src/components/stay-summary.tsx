import { formatDate, nightsBetween } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";

type Props = { roomName: string; rooms: number; guests: number; checkIn: string; checkOut: string; totalPaise: number };

export function StaySummary({ roomName, rooms, guests, checkIn, checkOut, totalPaise }: Props) {
  const rows = [
    ["Check-in", formatDate(checkIn)],
    ["Check-out", formatDate(checkOut)],
    ["Stay", `${plural(nightsBetween(checkIn, checkOut), "night")}, ${plural(guests, "guest")}`],
  ];
  return (
    <>
      <h2 className="text-2xl">{roomName}{rooms > 1 ? ` × ${rooms}` : ""}</h2>
      <dl className="mt-4 divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>
        ))}
        <div className="flex justify-between gap-4 pt-4 text-xl font-bold"><dt>Total</dt><dd>{rupees(totalPaise)}</dd></div>
      </dl>
      <p className="mt-1 text-right text-muted">Taxes included</p>
    </>
  );
}
