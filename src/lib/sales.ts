import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, sales } from "@/db/schema";

export type Takings = { roomPaise: number; hallPaise: number };
export type Rates = { roomTax: number; hallTax: number };

export const takingsOf = (t: Takings) => t.roomPaise + t.hallPaise;

/** The tax inside a price that already includes it. `rate` is in hundredths of a percent. */
const taxIn = (paise: number, rate: number) => Math.round((paise * rate) / (10_000 + rate));
export const taxOf = (t: Takings, rates: Rates) => taxIn(t.roomPaise, rates.roomTax) + taxIn(t.hallPaise, rates.hallTax);

export const addUp = (days: Takings[]): Takings =>
  days.reduce((sum, d) => ({ roomPaise: sum.roomPaise + d.roomPaise, hallPaise: sum.hallPaise + d.hallPaise }), { roomPaise: 0, hallPaise: 0 });

/**
 * What the hotel sold on each day, first and last included. A stay counts on the nights the guest is here, not on the day
 * they pay, the way the hotel's own spreadsheet did it. Each room and hall gets its share of the booking's total, by price.
 */
export async function salesByDay(db: Db, from: string, to: string): Promise<Map<string, Takings>> {
  const found = await db.execute(sql`
    with lines as (
      select b.id, t.hall, x.check_in, x.check_out, x.check_out - x.check_in as nights, b.total_paise::numeric as total,
        (case when x.room_paise > 0 then x.room_paise + x.bedding_paise else t.price_paise end)::numeric * (x.check_out - x.check_in) as worth
      from booked_rooms x join bookings b on b.id = x.booking_id join room_types t on t.id = x.type_id
      where b.status = 'confirmed' and b.source <> 'closure' and b.total_paise > 0 and b.check_in <= ${to}::date and b.check_out > ${from}::date
    ), nightly as (
      select *, total * worth / sum(worth) over (partition by id) / nights as paise from lines
    ), sold as (
      select night::date as day, hall, paise from nightly, generate_series(greatest(check_in, ${from}::date), least(check_out - 1, ${to}::date), interval '1 day') as night
      union all
      select day, kind = 'hall', amount_paise from sales where day between ${from}::date and ${to}::date
    )
    select day::text as day, coalesce(round(sum(paise) filter (where not hall)), 0)::float8 as "roomPaise", coalesce(round(sum(paise) filter (where hall)), 0)::float8 as "hallPaise"
    from sold group by 1 order by 1`);
  // The local database wraps its rows; the live one is the list itself.
  const rows = ((found as unknown as { rows?: unknown }).rows ?? found) as (Takings & { day: string })[];
  return new Map(rows.map(({ day, ...takings }) => [day, takings]));
}

/** What staff added by hand. */
export const listSales = (db: Db, from: string, to: string) =>
  db.select().from(sales).where(and(gte(sales.day, from), lte(sales.day, to))).orderBy(asc(sales.day), asc(sales.createdAt));

/** Bookings staff added without a price, so their nights are missing from the figures. */
export const unpriced = (db: Db, from: string, to: string) =>
  db.select({ id: bookings.id, guestName: bookings.guestName, checkIn: bookings.checkIn }).from(bookings)
    .where(and(eq(bookings.status, "confirmed"), inArray(bookings.source, ["staff", "channel"]), eq(bookings.totalPaise, 0), lte(bookings.checkIn, to), sql`${bookings.checkOut} > ${from}`)).orderBy(asc(bookings.checkIn)).limit(50);
