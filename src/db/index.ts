import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { localMode } from "@/lib/env";
import * as schema from "./schema";
import { seedSamples } from "./seed";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { default: postgres } = await import("postgres");
    // prepare: false keeps this working behind connection poolers.
    return drizzle(postgres(url, { prepare: false, max: 5 }), { schema }) as unknown as Db;
  }
  if (!localMode()) throw new Error("DATABASE_URL is not set");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(".data", { recursive: true });
  return openLocal(".data/db");
}

/** An embedded Postgres for development and tests. No path means in memory. */
export async function openLocal(path?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { btree_gist } = await import("@electric-sql/pglite/contrib/btree_gist");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const db = drizzle(new PGlite({ dataDir: path, extensions: { btree_gist } }), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedSamples(db as unknown as Db);
  return db as unknown as Db;
}

const store = globalThis as unknown as { gulistanDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  store.gulistanDb ??= connect().catch((error) => {
    store.gulistanDb = undefined;
    throw error;
  });
  return store.gulistanDb;
}
