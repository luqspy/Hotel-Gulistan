import { isIP } from "node:net";
import { lte, sql } from "drizzle-orm";
import { headers } from "next/headers";
import type { Db } from "@/db";
import { rateLimits } from "@/db/schema";

/** One home or phone gets a whole block of IPv6 addresses, so the block counts as one visitor. */
export function network(address: string) {
  const plain = address.replace(/^::ffff:(?=[\d.]+$)/i, "").split("%")[0];
  if (isIP(plain) !== 6) return plain;
  const [head, tail] = plain.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const missing = tail === undefined ? 0 : 8 - start.length - end.length;
  const groups = [...start, ...Array(Math.max(0, missing)).fill("0"), ...end];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

export const visitor = async () => network((await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "unknown");

/** Counts one use, or `uses`, by an internet address, or by `who`, and says whether it is within the limit. Stored in the database so it holds across servers. */
export async function allow(db: Db, action: string, limit: number, minutes: number, who?: string, now = new Date(), uses = 1) {
  const user = who ?? (await visitor());
  const resetsAt = new Date(now.getTime() + minutes * 60_000);
  const at = now.toISOString();
  await db.delete(rateLimits).where(lte(rateLimits.resetsAt, now)); // Addresses are personal, so finished counts don't stay.
  const [row] = await db
    .insert(rateLimits)
    .values({ key: `${action}:${user}`, count: uses, resetsAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetsAt} <= ${at}::timestamptz then ${uses}::int else ${rateLimits.count} + ${uses}::int end`,
        resetsAt: sql`case when ${rateLimits.resetsAt} <= ${at}::timestamptz then ${resetsAt.toISOString()}::timestamptz else ${rateLimits.resetsAt} end`,
      },
    })
    .returning();
  return row.count <= limit;
}
