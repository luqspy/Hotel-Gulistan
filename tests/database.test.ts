import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { sql } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { openLocal } from "@/db";
import { openPostgres } from "@/db/client";

test("only the site's own database account can read the tables", async () => {
  const db = await openLocal();
  const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows: Record<string, unknown>[] }).rows;
  expect(await rows(sql`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`)).toEqual([]);
  expect((await rows(sql`select count(*)::int as n from rooms`))[0].n).toBeGreaterThan(0);
  // Someone else, even when given every permission.
  await db.execute(sql`create role outsider`);
  await db.execute(sql`grant all on all tables in schema public to outsider`);
  await db.execute(sql`set role outsider`);
  expect((await rows(sql`select count(*)::int as n from rooms`))[0].n).toBe(0);
  await expect(db.execute(sql`insert into customers (email) values ('x@example.com')`)).rejects.toThrow();
});

// Supabase's pooler leaves some queries unanswered when several share a connection, and the page never loads.
test("each database connection carries one query at a time", () => {
  expect(openPostgres("postgresql://u:p@db.example.com:6543/postgres", 5).options).toMatchObject({ max_pipeline: 1, prepare: false });
});

test("a wrong database address is refused without showing it, and a real one is encrypted", async () => {
  expect(() => openPostgres("https://secret.example.com", 1)).toThrow(/must be a Postgres connection string/);
  expect(() => openPostgres("https://secret.example.com", 1)).not.toThrow(/secret/);
  expect(openPostgres("postgresql://u:p@db.example.com:6543/postgres", 1).options.ssl).toBe("require");
  expect(openPostgres("postgresql://u:p@db.example.com/postgres?sslmode=disable", 1).options.ssl).toBe("require");
  expect(openPostgres("postgresql://u:p@db.example.com/postgres?sslmode=verify-full", 1).options.ssl).toBe("verify-full");
  expect(openPostgres("postgresql://u:p@127.0.0.1/postgres", 1).options.ssl).toBeFalsy();
  vi.stubEnv("DATABASE_CA", "one\\ntwo");
  expect(openPostgres("postgresql://u:p@db.example.com/postgres", 1).options.ssl).toMatchObject({ ca: "one\ntwo", rejectUnauthorized: true });
  vi.unstubAllEnvs();
});

test("bookings made before there were room types keep their room, price and dates", async () => {
  const db = new PGlite({ extensions: { btree_gist } });
  const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort();
  const run = (list: string[]) => db.transaction(async (tx) => { for (const f of list) await tx.exec(readFileSync(`drizzle/${f}`, "utf8")); });
  await run(files.filter((f) => f < "0007"));
  await db.exec(`
    insert into rooms (number, name, description, price_paise, max_guests, active, sort) values
      ('SR-1', 'Standard Room', 'One', 180000, 2, true, 1), ('SR-2', 'Standard Room', 'Two', 180000, 2, false, 2), ('D-1', 'Double Room', 'Three', 200000, 2, true, 3);
    insert into bookings (token, reference, room_id, check_in, check_out, guests, guest_name, plan, subtotal_paise, discount_paise, total_paise, status, source)
      select 't' || s, 'r' || s, (select id from rooms where number = 'SR-1'), '2026-12-26', '2026-12-28', 2, 'Guest', 'full', 360000, 356400, 3600, s, 'web' from unnest(array['confirmed', 'cancelled', 'expired']) s;`);
  await run(files.filter((f) => f >= "0007"));
  const { rows } = await db.query(`select b.reference, r.number, t.slug, x.room_paise, x.check_in::text, x.check_out::text, x.status from booked_rooms x
    join bookings b on b.id = x.booking_id join rooms r on r.id = x.room_id join room_types t on t.id = x.type_id order by 1`);
  const same = { number: "SR-1", slug: "old-standard-room", room_paise: 180000, check_in: "2026-12-26", check_out: "2026-12-28" };
  expect(rows).toEqual(["cancelled", "confirmed", "expired"].map((status) => ({ reference: `r${status}`, ...same, status })));
  expect((await db.query("select slug, price_paise, adults, active from room_types order by slug")).rows).toEqual([
    { slug: "old-double-room", price_paise: 200000, adults: 2, active: true }, { slug: "old-standard-room", price_paise: 180000, adults: 2, active: true },
  ]);
  await db.exec("update bookings set status = 'cancelled' where reference = 'rconfirmed'");
  expect((await db.query("select distinct status from booked_rooms where status = 'confirmed'")).rows).toEqual([]);
});
