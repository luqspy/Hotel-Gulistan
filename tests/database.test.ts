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
