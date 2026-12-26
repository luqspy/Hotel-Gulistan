import type { Cart } from "./cart";
import { addDays, stayProblem, today } from "./dates";

type Params = Record<string, string | string[] | undefined>;
export type Stay = { checkIn: string; checkOut: string };

/**
 * The stay to show prices and free rooms for: from the address bar, where anything could have been typed,
 * else the dates in the cart, else tonight.
 */
export function readStay(params: Params, cart?: Cart | null) {
  const asked: Stay = { checkIn: String(params.checkIn ?? ""), checkOut: String(params.checkOut ?? "") };
  const typed = Boolean(params.checkIn || params.checkOut);
  const problem = typed ? stayProblem(asked.checkIn, asked.checkOut) : null;
  if (typed && !problem) return { stay: asked, problem, chosen: true };
  if (cart && !stayProblem(cart.checkIn, cart.checkOut)) return { stay: { checkIn: cart.checkIn, checkOut: cart.checkOut }, problem, chosen: true };
  return { stay: { checkIn: today(), checkOut: addDays(today(), 1) }, problem, chosen: false };
}

export const stayQuery = (s: Stay) => new URLSearchParams({ checkIn: s.checkIn, checkOut: s.checkOut }).toString();
