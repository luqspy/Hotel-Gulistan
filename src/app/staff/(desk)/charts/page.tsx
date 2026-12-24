import Link from "next/link";
import { getDb } from "@/db";
import { trends } from "@/lib/desk";
import { plural } from "@/lib/format";
import { requireStaff } from "@/lib/staff";
import { Charts } from "./charts";

const periods = [3, 6, 12, 24];

export default async function ChartsPage({ searchParams }: PageProps<"/staff/charts">) {
  await requireStaff("manager");
  const asked = Number((await searchParams).months);
  const months = periods.includes(asked) ? asked : 12;
  const data = await trends(await getDb(), months);
  return (
    <>
      <h1 className="text-4xl">Charts</h1>
      <nav aria-label="Period" className="mt-4 flex flex-wrap gap-x-6">
        {periods.map((p) => <Link key={p} href={`/staff/charts?months=${p}`} aria-current={p === months ? "page" : undefined} className={`tap ${p === months ? "font-semibold underline underline-offset-4" : ""}`}>{p} months</Link>)}
      </nav>
      <p className="mt-2 max-w-2xl text-muted">Months follow the date in Srinagar, and this month is still in progress. Occupancy uses the {plural(data.openRooms, "room")} on the website today.</p>
      <Charts {...data} />
    </>
  );
}
