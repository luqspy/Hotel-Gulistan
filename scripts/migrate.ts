// Creates or updates the tables in DATABASE_URL.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../src/db/schema";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL first");
  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  await client.end();
  console.log("Database is ready");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
