import { z } from "zod";
import { MAX_ROOMS } from "./hotel";

/**
 * True when another website made the visitor's browser send this. Browsers say so in Sec-Fetch-Site;
 * older ones only send Origin. Calls that don't come from a browser have neither.
 */
export function fromAnotherSite(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin";
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== (request.headers.get("host") ?? new URL(request.url).host);
  } catch {
    return true;
  }
}

/** The body as text, or null if it is larger than `limit` bytes. Stops reading there, so a huge one can't fill the memory. */
export async function readText(request: Request, limit = 64 * 1024) {
  if (!request.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The body as JSON, or null if it is too large or isn't JSON. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return JSON.parse((await readText(request)) ?? "null");
  } catch {
    return null;
  }
}

/** The rooms a guest picked, as the cart sends them. */
export const RoomsInput = z.array(z.object({
  typeId: z.uuid(), adults: z.number().int().min(0).max(20), children: z.number().int().min(0).max(20), bedding: z.boolean(), day: z.iso.date().optional(),
})).min(1, "Choose at least one room.").max(MAX_ROOMS + 1);

/** Removes invisible control characters and broken halves of characters. Excel files and the database can't hold them. */
export const printable = (text: string) => text.replace(/(?![\t\n\r])[\p{Cc}\p{Cs}\uFFFE\uFFFF]/gu, "");
