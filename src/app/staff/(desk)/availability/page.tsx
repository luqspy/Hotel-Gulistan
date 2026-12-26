import Link from "next/link";
import { getDb } from "@/db";
import { addDays, formatDate, isDate, today } from "@/lib/dates";
import { roomNights } from "@/lib/desk";
import { requireStaff } from "@/lib/staff";

const DAYS = 14;
const short = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export default async function Availability({ searchParams }: PageProps<"/staff/availability">) {
  await requireStaff();
  const { from } = await searchParams;
  const start = isDate(from) ? from : today();
  const { dates, rooms } = await roomNights(await getDb(), start, DAYS);
  return (
    <>
      <h1 className="text-4xl">Availability</h1>
      <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-3">
        <form className="flex items-end gap-3"><label className="font-semibold">Starting<input key={start} className="field mt-1 font-normal" type="date" name="from" defaultValue={start} required /></label><button className="btn-plain">Show</button></form>
        <Link className="tap link" href={`/staff/availability?from=${addDays(start, -DAYS)}`}>Two weeks earlier</Link>
        <Link className="tap link" href={`/staff/availability?from=${addDays(start, DAYS)}`}>Two weeks later</Link>
      </div>
      <p className="mt-6">Each column is one night, or one day for the hall. Choose a free night to add a booking, or a name to open it.</p>
      <div className="mt-4 overflow-x-auto rounded-xl border border-line bg-white" tabIndex={0} role="region" aria-label="Room availability">
        <table className="w-full min-w-[64rem] table-fixed border-collapse text-sm">
          <thead><tr>
            <th scope="col" className="sticky left-0 z-10 w-28 bg-white p-2 pl-4 text-left">Room</th>
            {dates.map((d) => <th key={d} scope="col" className={`p-2 text-left font-semibold ${d === today() ? "bg-gold/50" : ""}`}><span className={`block font-normal ${d === today() ? "" : "text-muted"}`}>{short(d, { weekday: "short" })}</span>{short(d, { day: "numeric", month: "short" })}</th>)}
          </tr></thead>
          <tbody>
            {rooms.map(({ room, nights }) => (
              <tr key={room.id} className="border-t border-line">
                <th scope="row" className="sticky left-0 z-10 bg-white p-2 pl-4 text-left font-semibold">{room.hall ? room.name : room.number}{!room.hall && <span className="block font-normal text-muted">{room.name}</span>}{!room.active && <span className="block font-normal text-muted">Not on website</span>}</th>
                {nights.map((stay, i) => {
                  const date = dates[i];
                  if (!stay) {
                    return <td key={date} className="border-l border-line p-0">{date >= today() ? <Link className="flex min-h-12 items-center px-2 text-leaf hover:bg-sand" href={`/staff/new?room=${encodeURIComponent(room.number)}&date=${date}`} aria-label={`${room.hall ? room.name : `Room ${room.number}`}, ${formatDate(date)}: free, add a booking`}>Free</Link> : <span className="px-2 text-muted">Free</span>}</td>;
                  }
                  if (stay.source === "closure") return <td key={date} className="truncate border-l border-line bg-line px-2" title={stay.guestName}>Closed</td>;
                  if (stay.status === "held") return <td key={date} className="border-l border-line px-2 text-muted">Paying now</td>;
                  return <td key={date} className="border-l border-white bg-ink p-0 text-white"><Link className="flex min-h-12 items-center px-2 hover:underline" href={`/staff/bookings/${stay.id}`} title={stay.guestName}><span className="truncate">{stay.guestName}</span></Link></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rooms.length && <p className="mt-4">There are no rooms yet.</p>}
    </>
  );
}
