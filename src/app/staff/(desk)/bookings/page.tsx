import { asc } from "drizzle-orm";
import Link from "next/link";
import { BookingFilters } from "@/components/booking-filters";
import { getDb } from "@/db";
import { rooms } from "@/db/schema";
import { formatDate } from "@/lib/dates";
import { bookingStates, filterQuery, PAGE, readFilters, searchBookings } from "@/lib/desk";
import { plural, rupees } from "@/lib/format";
import { can, requireStaff } from "@/lib/staff";

export default async function Bookings({ searchParams }: PageProps<"/staff/bookings">) {
  const me = await requireStaff();
  const db = await getDb();
  const query = await searchParams;
  const filters = readFilters(query);
  const page = Math.min(Math.max(1, Math.floor(Number(query.page)) || 1), 10_000);
  const [{ rows, total }, allRooms] = await Promise.all([
    searchBookings(db, filters, page),
    db.select({ number: rooms.number, name: rooms.name }).from(rooms).orderBy(asc(rooms.sort), asc(rooms.number)),
  ]);
  const params = filterQuery(filters);
  const to = (n: number) => `/staff/bookings?${params ? `${params}&` : ""}page=${n}`;
  const last = Math.max(1, Math.ceil(total / PAGE));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl">Bookings</h1>
        <Link className="btn" href="/staff/new">Add a booking</Link>
      </div>
      <form key={params} className="mt-8 grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="font-semibold sm:col-span-2">Search<input className="field mt-1 font-normal" type="search" name="q" maxLength={100} placeholder="Reference, name, email or phone" defaultValue={filters.q} /></label>
        <BookingFilters filters={filters} rooms={allRooms} />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2"><button className="btn">Show bookings</button>{params && <Link className="link" href="/staff/bookings">Clear</Link>}</div>
      </form>

      <div className="mt-10 flex flex-wrap items-baseline justify-between gap-4">
        <p role="status" className="font-semibold">{plural(total, "booking")}</p>
        {can(me, "manager") && total > 0 && <a className="link" href={`/staff/export?${params}`}>Download these as Excel</a>}
      </div>
      <ul className="mt-3 divide-y divide-line border-y border-line">
        {rows.map(({ booking: b, room, state, money, balancePaise }) => (
          <li key={b.id} className="grid gap-x-8 gap-y-1 py-4 md:grid-cols-[1.3fr_1.2fr_1fr]">
            <div className="min-w-0 break-words">
              <Link className="link" href={`/staff/bookings/${b.id}`}>{b.guestName}</Link>
              <p className="text-muted">{b.reference}{b.phone && ` · ${b.phone}`}</p>
            </div>
            <div><p>{formatDate(b.checkIn)} to {formatDate(b.checkOut)}</p><p className="text-muted">Room {room.number}, {plural(b.guests, "guest")}</p></div>
            <div><p className="font-semibold">{bookingStates[state]}</p><p className="text-muted">{money}{balancePaise > 0 && `, ${rupees(balancePaise)} owed`}</p></div>
          </li>
        ))}
        {!rows.length && <li className="py-6">No bookings match. Try fewer filters.</li>}
      </ul>
      {last > 1 && (
        <nav aria-label="Pages" className="mt-6 flex items-center gap-6">
          {page > 1 && <Link className="btn-plain" href={to(page - 1)}>Newer</Link>}
          <span>Page {page} of {last}</span>
          {page < last && <Link className="btn-plain" href={to(page + 1)}>Older</Link>}
        </nav>
      )}
    </>
  );
}
