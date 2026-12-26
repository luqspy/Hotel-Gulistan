import { z } from "zod";

/**
 * Beds24, the channel manager: a paid service that is connected to Booking.com, Agoda and Goibibo, which don't accept a
 * connection from a single hotel. Its rules are at https://beds24.com/api/v2/. Only src/lib/channels.ts uses this file.
 */
const API = "https://api.beds24.com/v2";

/** Something Beds24 refused or didn't answer, in words staff can read. */
export class ChannelError extends Error {}

const refreshToken = () => process.env.BEDS24_REFRESH_TOKEN?.trim() ?? "";
export const channelsReady = () => refreshToken() !== "";

async function ask(path: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  try {
    const response = await fetch(`${API}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    throw new ChannelError("Beds24 didn't answer.");
  }
}

const said = (body: unknown) => z.object({ error: z.string() }).safeParse(body).data?.error ?? "";

/** Works for an hour or a day. Kept in memory only. */
let access: { key: string; token: string; until: number } | undefined;

async function accessToken() {
  const key = refreshToken();
  if (access?.key === key && access.until > Date.now()) return access.token;
  const { body } = await ask("/authentication/token", { headers: { refreshToken: key } });
  const given = z.object({ token: z.string().min(1), expiresIn: z.number() }).safeParse(body);
  if (!given.success) throw new ChannelError("Beds24 didn't accept the key. Make a new one on the Travel sites page.");
  access = { key, token: given.data.token, until: Date.now() + (given.data.expiresIn - 120) * 1000 };
  return access.token;
}

async function call(path: string, send?: unknown): Promise<unknown> {
  for (const again of [true, false]) {
    const headers: Record<string, string> = { token: await accessToken() };
    if (send) headers["Content-Type"] = "application/json";
    const { status, body } = await ask(path, { method: send ? "POST" : "GET", headers, body: send ? JSON.stringify(send) : undefined });
    if (status === 401 && again) { access = undefined; continue; }
    if (status === 429) throw new ChannelError("Beds24 asked us to slow down. The next try is in a few minutes.");
    if (status >= 400) throw new ChannelError(`Beds24 refused: ${said(body) || `error ${status}`}`);
    return body;
  }
}

/** Swaps the code from Beds24's API page, which works once and for a day, for the lasting key. */
export async function makeKey(code: string) {
  const { body } = await ask("/authentication/setup", { headers: { code, deviceName: "hotel-website" } });
  const given = z.object({ refreshToken: z.string().min(1) }).safeParse(body);
  if (!given.success) throw new ChannelError("Beds24 didn't accept that code. Codes work once, and only for 24 hours, so make a new one.");
  return given.data.refreshToken;
}

const Page = z.object({ data: z.array(z.unknown()), pages: z.object({ nextPageExists: z.boolean() }).optional() });

async function* pages(path: string, query: URLSearchParams) {
  for (let page = 1; page <= 50; page++) {
    if (page > 1) query.set("page", String(page));
    const answer = Page.safeParse(await call(`${path}?${query}`));
    if (!answer.success) throw new ChannelError("Beds24 sent an answer we couldn't read.");
    yield* answer.data.data;
    if (!answer.data.pages?.nextPageExists) return;
  }
  throw new ChannelError("Beds24 sent more than we can read at once.");
}

const text = z.string().nullish().transform((v) => v?.trim() ?? "");
const number = z.number().nullish().transform((v) => v ?? 0);
const Booking = z.object({
  id: z.number().int(), roomId: z.number().int(), status: z.string(), arrival: z.iso.date(), departure: z.iso.date(), roomQty: number, numAdult: number, numChild: number,
  firstName: text, lastName: text, email: text, phone: text, mobile: text, comments: text, price: number, channel: text, apiReference: text, custom1: text,
});
export type RemoteBooking = z.infer<typeof Booking>;

/** Bookings that haven't ended, cancelled ones too. With `since`, only those changed after it. */
export async function readBookings(since?: Date): Promise<RemoteBooking[]> {
  const query = new URLSearchParams(["confirmed", "new", "cancelled", "black"].map((s) => ["status", s]));
  if (since) query.set("modifiedFrom", since.toISOString().slice(0, 19));
  const list: RemoteBooking[] = [];
  for await (const row of pages("/bookings", query)) {
    const booking = Booking.safeParse(row);
    // Leaving one out quietly could sell its room twice.
    if (!booking.success) throw new ChannelError(`Beds24 sent a booking we couldn't read: ${z.object({ id: z.number() }).safeParse(row).data?.id ?? "no number"}.`);
    list.push(booking.data);
  }
  return list;
}

const Property = z.object({ name: text, currency: text, roomTypes: z.array(z.object({ id: z.number().int(), name: text, qty: number })).nullish() });

/** Every room type set up at Beds24, and how many rooms it has there. */
export async function readRoomTypes() {
  const list: { id: number; name: string; qty: number; currency: string }[] = [];
  for await (const row of pages("/properties", new URLSearchParams({ includeAllRooms: "true" }))) {
    const property = Property.safeParse(row);
    if (!property.success) throw new ChannelError("Beds24 sent a property we couldn't read.");
    for (const { id, name, qty } of property.data.roomTypes ?? []) list.push({ id, name, qty, currency: property.data.currency });
  }
  return list;
}

export type Change = { id?: number; roomId?: number; arrival?: string; departure?: string; status?: "black" | "cancelled"; lastName?: string; custom1?: string };
const Result = z.object({ success: z.boolean(), new: z.object({ id: z.coerce.number().int() }).nullish(), errors: z.array(z.object({ message: text })).nullish() });

/** Adds or changes entries. The answers come back in the same order: the id, or why not. */
export async function writeBookings(changes: Change[]): Promise<{ id?: number; error?: string }[]> {
  const answers = z.array(Result).safeParse(await call("/bookings", changes));
  if (!answers.success || answers.data.length !== changes.length) throw new ChannelError("Beds24 sent an answer we couldn't read.");
  return answers.data.map((a, i) => {
    const id = changes[i].id ?? a.new?.id;
    return a.success && id ? { id } : { error: a.errors?.map((e) => e.message).join(" ") || "no reason given" };
  });
}
