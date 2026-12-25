import postgres from "postgres";

/** Opens a real Postgres database. Always encrypted, unless it is on this computer. */
export function openPostgres(url: string, max: number) {
  let address: URL | undefined;
  try { address = new URL(url); } catch { /* reported below, without the password that may be in it */ }
  if (!address || !/^postgres(ql)?:$/.test(address.protocol)) throw new Error("DATABASE_URL must be a Postgres connection string, starting with postgresql://");
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(address.hostname);
  // prepare: false keeps this working behind connection poolers.
  return postgres(url, { prepare: false, max, ...(here || address.searchParams.has("sslmode") ? {} : { ssl: "require" as const }) });
}
