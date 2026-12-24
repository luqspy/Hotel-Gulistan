import { stayProblem } from "./dates";

type Params = Record<string, string | string[] | undefined>;

const whole = (value: unknown, fallback: number, max: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : fallback;
};

/** Reads a stay from the address bar, where anything could have been typed. */
export function readStay(params: Params) {
  const stay = {
    checkIn: String(params.checkIn ?? ""),
    checkOut: String(params.checkOut ?? ""),
    guests: whole(params.guests, 2, 30),
    rooms: whole(params.rooms, 1, 10),
  };
  const room = typeof params.room === "string" ? params.room : undefined;
  return { stay, room, asked: Boolean(params.checkIn || params.checkOut), problem: stayProblem(stay.checkIn, stay.checkOut) };
}

export const stayQuery = (s: ReturnType<typeof readStay>["stay"]) =>
  new URLSearchParams({ checkIn: s.checkIn, checkOut: s.checkOut, guests: String(s.guests), rooms: String(s.rooms) }).toString();
