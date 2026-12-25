import postgres from "postgres";

/**
 * Opens a real Postgres database. Always encrypted, unless it is on this computer. With the provider's certificate in
 * DATABASE_CA it also proves that the server is really theirs; without it, only someone who can redirect the connection could pose as it.
 */
export function openPostgres(url: string, max: number) {
  let address: URL | undefined;
  try { address = new URL(url); } catch { /* reported below, without the password that may be in it */ }
  if (!address || !/^postgres(ql)?:$/.test(address.protocol)) throw new Error("DATABASE_URL must be a Postgres connection string, starting with postgresql://");
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(address.hostname);
  const ca = process.env.DATABASE_CA?.replace(/\\n/g, "\n").trim();
  const strict = address.searchParams.get("sslmode") === "verify-full";
  // Set here whatever the address says, so sslmode=disable can't switch encryption off.
  const ssl = ca ? { ca, rejectUnauthorized: true } : strict ? ("verify-full" as const) : ("require" as const);
  // prepare: false keeps this working behind connection poolers.
  return postgres(url, { prepare: false, max, ...(here ? {} : { ssl }) });
}
