import { stayProblem } from "./dates";

type Params = Record<string, string | string[] | undefined>;
export type Stay = { checkIn: string; checkOut: string; guests: number };

/** Reads a stay from the address bar, where anything could have been typed. */
export function readStay(params: Params) {
  const guests = Number(params.guests);
  const stay: Stay = {
    checkIn: String(params.checkIn ?? ""),
    checkOut: String(params.checkOut ?? ""),
    guests: Number.isInteger(guests) && guests >= 1 && guests <= 20 ? guests : 2,
  };
  return { stay, asked: Boolean(params.checkIn || params.checkOut), problem: stayProblem(stay.checkIn, stay.checkOut) };
}

export const stayQuery = (s: Stay) => new URLSearchParams({ checkIn: s.checkIn, checkOut: s.checkOut, guests: String(s.guests) }).toString();
