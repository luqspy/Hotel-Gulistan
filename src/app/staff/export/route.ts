import { getDb } from "@/db";
import { today } from "@/lib/dates";
import { exportRows, readFilters } from "@/lib/desk";
import { bookingsWorkbook } from "@/lib/excel";
import { plural } from "@/lib/format";
import { record, requireStaff } from "@/lib/staff";

export async function GET(request: Request) {
  const person = await requireStaff("manager");
  const db = await getDb();
  const filters = readFilters(Object.fromEntries(new URL(request.url).searchParams));
  const rows = await exportRows(db, filters);
  const file = await bookingsWorkbook(rows);
  const used = Object.entries(filters).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ");
  await record(db, person, "Downloaded bookings to Excel", `${plural(rows.length, "booking")}${used ? `, ${used}` : ""}`);
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="gulistan-bookings-${today()}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
