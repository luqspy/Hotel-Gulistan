import { hotel, MAX_DAYS_AHEAD, MAX_NIGHTS } from "./hotel";

// Stays are calendar dates (YYYY-MM-DD) at the hotel, never timestamps.
const DAY = 86_400_000;

export function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export const today = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: hotel.timeZone }).format(now);

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export const nightsBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** One day, written as a stay: a hall is booked from this day until the next. */
export const oneDay = (day: string) => ({ checkIn: day, checkOut: addDays(day, 1) });

export const daysOf = (stay: { checkIn: string; checkOut: string }) =>
  Array.from({ length: Math.max(0, nightsBetween(stay.checkIn, stay.checkOut)) }, (_, i) => addDays(stay.checkIn, i));

export const formatDate = (date: string) =>
  new Intl.DateTimeFormat("en-IN", {
    weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

/** Returns what is wrong with a stay, or null when it can be booked. */
export function stayProblem(checkIn: unknown, checkOut: unknown, now = new Date()): string | null {
  if (!isDate(checkIn) || !isDate(checkOut)) return "Choose a check-in and a check-out date.";
  if (checkIn < today(now)) return "Check-in can't be in the past.";
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) return "Check-out must be after check-in.";
  if (nights > MAX_NIGHTS) return `For stays longer than ${MAX_NIGHTS} nights, please call reception.`;
  if (checkIn > addDays(today(now), MAX_DAYS_AHEAD)) return "Bookings open one year ahead.";
  return null;
}
