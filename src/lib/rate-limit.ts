import { lte, sql } from "drizzle-orm";
import { headers } from "next/headers";
import type { Db } from "@/db";
import { rateLimits } from "@/db/schema";

/** Counts one use by an internet address, or by `who`, and says whether it is within the limit. Stored in the database so it holds across servers. */
export async function allow(db: Db, action: string, limit: number, minutes: number, who?: string, now = new Date()) {
  const user = who ?? ((await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "unknown");
  const resetsAt = new Date(now.getTime() + minutes * 60_000);
  const at = now.toISOString();
  await db.delete(rateLimits).where(lte(rateLimits.resetsAt, now)); // Addresses are personal, so finished counts don't stay.
  const [row] = await db
    .insert(rateLimits)
    .values({ key: `${action}:${user}`, count: 1, resetsAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetsAt} <= ${at}::timestamptz then 1 else ${rateLimits.count} + 1 end`,
        resetsAt: sql`case when ${rateLimits.resetsAt} <= ${at}::timestamptz then ${resetsAt.toISOString()}::timestamptz else ${rateLimits.resetsAt} end`,
      },
    })
    .returning();
  return row.count <= limit;
}
