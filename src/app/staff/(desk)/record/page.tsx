import { count, desc } from "drizzle-orm";
import Link from "next/link";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { formatMoment } from "@/lib/format";
import { requireStaff } from "@/lib/staff";

const PAGE = 50;

export default async function ChangeRecord({ searchParams }: PageProps<"/staff/record">) {
  await requireStaff("owner");
  const page = Math.min(Math.max(1, Math.floor(Number((await searchParams).page)) || 1), 10_000);
  const db = await getDb();
  const [rows, [{ n }]] = await Promise.all([
    db.select().from(auditLog).orderBy(desc(auditLog.at)).limit(PAGE).offset((page - 1) * PAGE),
    db.select({ n: count() }).from(auditLog),
  ]);
  return (
    <>
      <h1 className="text-4xl">Change record</h1>
      <p className="mt-3 max-w-xl">What staff did, newest first. Nobody can edit or delete it here.</p>
      <ul className="mt-8 divide-y divide-line rounded-xl border border-line bg-white px-5 sm:px-7">
        {rows.map((r) => (
          <li key={r.id} className="grid gap-x-8 gap-y-1 py-3 md:grid-cols-[13rem_1fr]">
            <p className="text-muted">{formatMoment(r.at)}</p>
            <p className="min-w-0 break-words"><strong>{r.staffName}</strong> · {r.action}{r.detail && `: ${r.detail}`} {r.bookingId && <Link className="link" href={`/staff/bookings/${r.bookingId}`}>Open booking</Link>}</p>
          </li>
        ))}
      </ul>
      <nav aria-label="Pages" className="mt-6 flex items-center gap-6">
        {page > 1 && <Link className="btn-plain" href={`/staff/record?page=${page - 1}`}>Newer</Link>}
        {page * PAGE < n && <Link className="btn-plain" href={`/staff/record?page=${page + 1}`}>Older</Link>}
      </nav>
    </>
  );
}
