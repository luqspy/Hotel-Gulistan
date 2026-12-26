import writeExcelFile from "write-excel-file/node";
import { nightsBetween } from "./dates";
import { bookingStates, type exportRows } from "./desk";
import { hotel } from "./hotel";
import { keptOf, refundOf } from "./refunds";
import { printable } from "./request";
import { plural } from "./format";
import { roomNames } from "./rooms";

type Row = Awaited<ReturnType<typeof exportRows>>[number];
type Column = { header: string; width: number; value: (row: Row) => string | number | Date | null; format?: string };

// Excel has no time zones, so a moment is written as the clock in Srinagar showed it.
const local = (at: Date) => new Date(`${new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "medium", timeZone: hotel.timeZone }).format(at).replace(" ", "T")}Z`);
const day = (date: string) => new Date(`${date}T00:00:00Z`);
const DAY = "dd mmm yyyy";
const MONEY = "#,##0.00";

const columns: Column[] = [
  { header: "Booking ID", width: 14, value: (r) => r.booking.reference },
  { header: "Customer name", width: 24, value: (r) => r.booking.guestName },
  { header: "Email", width: 28, value: (r) => r.booking.email },
  { header: "Phone number", width: 17, value: (r) => r.booking.phone },
  { header: "Room number", width: 18, value: (r) => r.rooms.map((l) => l.number).join(", ") },
  { header: "Room type", width: 26, value: (r) => roomNames(r.rooms) },
  { header: "Dining", width: 14, value: (r) => { const n = r.rooms.filter((l) => l.dining).length; return n ? plural(n, "room") : "No"; } },
  { header: "Extra bedding", width: 14, value: (r) => { const n = r.rooms.filter((l) => l.bedding).length; return n ? plural(n, "room") : "No"; } },
  { header: "Guests", width: 9, value: (r) => r.booking.guests || null },
  { header: "Check-in date", width: 14, value: (r) => day(r.booking.checkIn), format: DAY },
  { header: "Check-out date", width: 14, value: (r) => day(r.booking.checkOut), format: DAY },
  { header: "Number of nights", width: 16, value: (r) => nightsBetween(r.booking.checkIn, r.booking.checkOut) },
  { header: "Total amount (INR)", width: 18, value: (r) => r.booking.totalPaise / 100, format: MONEY },
  { header: "Advance payment (INR)", width: 21, value: (r) => r.payments.reduce((n, p) => (p.kind === "advance" ? n + keptOf(p) : n), 0) / 100, format: MONEY },
  { header: "Paid, less refunds (INR)", width: 24, value: (r) => r.paidPaise / 100, format: MONEY },
  { header: "Refunded (INR)", width: 16, value: (r) => r.payments.reduce((n, p) => (p.status === "refunded" ? n + refundOf(p) : n), 0) / 100, format: MONEY },
  { header: "Remaining balance (INR)", width: 23, value: (r) => r.balancePaise / 100, format: MONEY },
  { header: "Payment status", width: 24, value: (r) => r.money },
  { header: "Booking status", width: 20, value: (r) => bookingStates[r.state] },
  { header: "Booking created", width: 19, value: (r) => local(r.booking.createdAt), format: "dd mmm yyyy hh:mm" },
  { header: "Transaction reference", width: 34, value: (r) => r.payments.filter((p) => p.paidAt).map((p) => p.paymentId ?? p.note ?? p.method).join(", ") || null },
];

/** Text cells are stored as text, so a guest's name can never run as a formula. */
export function bookingsWorkbook(rows: Row[]) {
  const header = columns.map((c) => ({ value: c.header, fontWeight: "bold" as const }));
  const body = rows.map((row) => columns.map((c) => {
    const value = c.value(row);
    if (value === null) return null;
    if (typeof value === "string") return { value: printable(value), type: String, format: "@" };
    return value instanceof Date ? { value, type: Date, format: c.format } : { value, type: Number, format: c.format };
  }));
  return writeExcelFile([header, ...body], { sheet: "Bookings", columns: columns.map((c) => ({ width: c.width })), stickyRowsCount: 1 }).toBuffer();
}
