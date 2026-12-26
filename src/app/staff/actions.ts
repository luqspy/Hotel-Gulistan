"use server";

import { and, asc, count, eq, gt, inArray, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { bookedRooms, bookings, coupons, emails, extras, payments, photos, rooms, roomTypes, sales, type Coupon, type Staff } from "@/db/schema";
import { BookingError, cancelBooking, claimRefund, createClosure, createStaffBooking, editBooking, finishRefund, linesFor, moveRoom, recordDeskPayment, settleDeskRefund, voidDeskPayment } from "@/lib/bookings";
import { ChannelError, makeKey, readRoomTypes } from "@/lib/beds24";
import { syncChannels, syncSoon } from "@/lib/channels";
import { addDays, formatDate, isDate, stayProblem, today } from "@/lib/dates";
import { deliver } from "@/lib/email";
import { rupees } from "@/lib/format";
import { refundPayment } from "@/lib/payments";
import { REFUND_SHARES, refundOf, type RefundShare } from "@/lib/refunds";
import { getExtras } from "@/lib/catalogue";
import { webPhoto } from "@/lib/photo";
import { per, roomNumbers } from "@/lib/rooms";
import { record, requireStaff } from "@/lib/staff";
import { methods } from "@/lib/status";

export type FormState = { error?: string; done?: string };

/** Pages under /staff all show live figures, so any change refreshes them together. */
const refresh = () => revalidatePath("/staff", "layout");
const idOf = (form: FormData) => z.uuid().safeParse(form.get("id"));
const missing: FormState = { error: "That couldn't be found. Reload the page and try again." };

/** Turns a refusal with a plain reason into a message. Anything else is a real fault. */
async function attempt(work: () => Promise<FormState>): Promise<FormState> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    return { error: error.message };
  } finally {
    syncSoon();
    refresh();
  }
}

const Share = z.coerce.number().refine((n): n is RefundShare => (REFUND_SHARES as readonly number[]).includes(n));

/** Sends one online payment back. Returns false if Razorpay refused, leaving it on the list to retry. */
async function sendRefund(db: Db, person: Staff, id: string, share?: RefundShare) {
  const payment = await claimRefund(db, id, share);
  const back = refundOf(payment);
  const amount = rupees(back);
  let result: { ok: boolean; done: boolean };
  try {
    // A refund that failed for certain is sent as a new one. One that got no answer is asked about again.
    const sent = await refundPayment(payment.paymentId!, back < payment.amountPaise ? back : null, `${id}-${payment.refundId ?? "first"}`);
    await finishRefund(db, id, sent);
    result = { ok: !sent.failed, done: sent.done };
  } catch (error) {
    console.error("Refund failed", error);
    if (await finishRefund(db, id, { id: null, done: false, failed: true, claimed: payment.refundId })) result = { ok: false, done: false };
    else {
      // The webhook brought Razorpay's answer before this gave up waiting.
      const [current] = await db.select().from(payments).where(eq(payments.id, id));
      result = { ok: current.status !== "refund_failed", done: current.status === "refunded" };
    }
  }
  // Outside the try: a fault while writing the change record must not make a sent refund look failed.
  await record(db, person, result.ok ? "Refunded online" : "Tried to refund online, but it failed", `${amount}${result.ok && !result.done ? ", being processed by Razorpay" : ""}`, payment.bookingId);
  return { ...result, bookingId: payment.bookingId };
}

export async function cancel(_: FormState, form: FormData): Promise<FormState> {
  const asked = form.get("share");
  const person = await requireStaff(asked ? "manager" : "reception");
  const id = idOf(form);
  const share = Share.safeParse(asked);
  if (!id.success || (asked && !share.success)) return missing;
  const db = await getDb();
  return attempt(async () => {
    const owed = await db.transaction(async (tx) => {
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id.data));
      if (booking?.source === "closure") throw new BookingError("Open the room again from Rooms and prices.");
      const due = await cancelBooking(tx as unknown as Db, id.data, share.data ?? 0);
      await record(tx, person, share.data ? `Cancelled with a ${share.data}% refund` : "Cancelled without a refund", booking.reference, id.data);
      return due;
    });
    const sent = [];
    for (const payment of owed) if (payment.method === "razorpay") sent.push(await sendRefund(db, person, payment.id));
    const byHand = owed.filter((p) => p.method !== "razorpay").reduce((n, p) => n + refundOf(p), 0);
    await deliver(db, id.data);
    if (sent.some((r) => !r.ok)) return { error: "The booking is cancelled, but a refund didn't go through. Check Razorpay, then try again below." };
    const online = !sent.length ? "Cancelled." : sent.every((r) => r.done) ? "Cancelled and refunded online." : "Cancelled. Razorpay is processing the refund.";
    return { done: byHand ? `${online} Now hand back ${rupees(byHand)} and mark it below.` : online };
  });
}

export async function refund(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = idOf(form);
  if (!id.success) return missing;
  const db = await getDb();
  return attempt(async () => {
    const [payment] = await db.select().from(payments).where(eq(payments.id, id.data));
    if (!payment) return missing;
    // Kept when the booking was cancelled, so nobody has said yet how much goes back.
    const share = payment.status === "paid" ? Share.safeParse(form.get("share")).data : undefined;
    if (payment.status === "paid" && !share) return { error: "Choose how much to refund." };
    if (payment.method !== "razorpay") {
      await db.transaction(async (tx) => {
        const settled = await settleDeskRefund(tx as unknown as Db, payment.id, share);
        await record(tx, person, "Handed money back", `${rupees(refundOf(settled))}, taken as ${methods[payment.method].toLowerCase()}`, payment.bookingId);
      });
      await deliver(db, payment.bookingId);
      return { done: "Marked as handed back." };
    }
    const { ok, done, bookingId } = await sendRefund(db, person, payment.id, share);
    await deliver(db, bookingId);
    return ok ? { done: done ? "Refunded." : "Razorpay is processing the refund." } : { error: "The refund didn't go through. Check Razorpay, then try again." };
  });
}

const rupeeAmount = z.coerce.number("Enter an amount.").min(1, "Enter ₹1 or more.").max(1_000_000).transform((v) => Math.round(v * 100));
const maybe = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);

const DeskPayment = z.object({ amount: rupeeAmount, method: z.enum(["cash", "upi", "card", "bank"]), note: maybe(100) });

export async function takePayment(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff();
  const id = idOf(form);
  const parsed = DeskPayment.safeParse(Object.fromEntries(form));
  if (!id.success) return missing;
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { amount, method, note } = parsed.data;
  const db = await getDb();
  return attempt(async () => {
    await db.transaction(async (tx) => {
      await recordDeskPayment(tx as unknown as Db, id.data, { amountPaise: amount, method, note });
      await record(tx, person, "Took a payment at the desk", `${rupees(amount)}, ${methods[method]}${note ? `, ${note}` : ""}`, id.data);
    });
    await deliver(db, id.data);
    return { done: `${rupees(amount)} recorded.` };
  });
}

export async function removePayment(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = idOf(form);
  if (!id.success) return missing;
  const db = await getDb();
  return attempt(async () => {
    await db.transaction(async (tx) => {
      const payment = await voidDeskPayment(tx as unknown as Db, id.data);
      await record(tx, person, "Removed a desk payment entered by mistake", `${rupees(payment.amountPaise)}, ${methods[payment.method]}`, payment.bookingId);
    });
    return { done: "Removed." };
  });
}

/** "price from ₹2,000 to ₹2,200", for the change record. */
function changes(pairs: [label: string, before: unknown, after: unknown][]) {
  const show = (v: unknown) => (v === null || v === undefined || v === "" ? "nothing" : Array.isArray(v) ? v.join(", ") || "nothing" : String(v));
  return pairs.filter(([, a, b]) => show(a) !== show(b)).map(([label, a, b]) => `${label} from ${show(a)} to ${show(b)}`).join("; ");
}

const Details = z.object({
  guestName: z.string().trim().min(2, "Enter the guest's name.").max(100),
  phone: z.string().trim().max(25).transform((v) => v || null),
  guests: z.coerce.number().int().min(1).max(20),
  notes: z.string().trim().max(500).transform((v) => v || null),
});

export async function editDetails(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff();
  const id = idOf(form);
  const parsed = Details.safeParse(Object.fromEntries(form));
  if (!id.success) return missing;
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const db = await getDb();
  return attempt(async () => {
    await db.transaction(async (tx) => {
      const old = await editBooking(tx as unknown as Db, id.data, parsed.data);
      const detail = changes([["name", old.guestName, parsed.data.guestName], ["phone", old.phone, parsed.data.phone], ["guests", old.guests, parsed.data.guests], ["notes", old.notes, parsed.data.notes]]);
      if (detail) await record(tx, person, "Changed booking details", detail, id.data);
    });
    return { done: "Saved." };
  });
}

export async function retryEmails() {
  await requireStaff();
  const db = await getDb();
  const waiting = await db.selectDistinct({ id: emails.bookingId }).from(emails).where(inArray(emails.status, ["pending", "failed"])).limit(20);
  for (const { id } of waiting) await deliver(db, id);
  refresh();
}

const NewBooking = z.object({
  checkIn: z.string(),
  checkOut: z.string(),
  guests: z.coerce.number().int().min(1).max(20),
  hallDay: maybe(10),
  guestName: z.string().trim().min(2, "Enter the guest's name.").max(100),
  phone: maybe(25),
  notes: maybe(500),
  total: z.union([z.literal("").transform(() => 0), rupeeAmount]),
});

export async function addBooking(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff();
  const parsed = NewBooking.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const roomIds = z.array(z.uuid()).min(1).max(50).safeParse(form.getAll("roomId"));
  if (!roomIds.success) return { error: "Choose at least one room." };
  const { total, ...input } = parsed.data;
  const problem = stayProblem(input.checkIn, input.checkOut);
  if (problem) return { error: problem };
  let id = "";
  const result = await attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const booking = await createStaffBooking(tx as unknown as Db, { ...input, roomIds: roomIds.data, bedding: form.get("bedding") === "on", totalPaise: total });
      id = booking.id;
      await record(tx, person, "Added a booking", `${booking.reference}, ${roomNumbers(await linesFor(tx, [id]))}, ${formatDate(booking.checkIn)} to ${formatDate(booking.checkOut)}${total ? `, ${rupees(total)}` : ""}`, id);
    });
    return {};
  });
  if (result.error) return result;
  redirect(`/staff/bookings/${id}`);
}

/** Puts the guest in another room, for example when theirs has a fault. */
export async function changeRoom(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff();
  const ids = z.object({ id: z.uuid(), roomId: z.uuid("Choose a room.") }).safeParse(Object.fromEntries(form));
  if (!ids.success) return { error: "Choose a room." };
  return attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const { booking, from, to } = await moveRoom(tx as unknown as Db, ids.data.id, ids.data.roomId);
      await record(tx, person, "Moved a guest to another room", `from ${from.number} to ${to.number}`, booking.id);
    });
    return { done: "Moved." };
  });
}

const Closure = z.object({ roomId: z.uuid("Choose a room."), checkIn: z.string(), checkOut: z.string(), reason: z.string().trim().min(2, "Enter a reason.").max(100) });

/** Shuts a room for repairs. Bookings already there stay, so the dates must be free. */
export async function closeRoom(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const parsed = Closure.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { checkIn, checkOut } = parsed.data;
  if (!isDate(checkIn) || !isDate(checkOut) || checkIn < today() || checkOut <= checkIn || checkOut > addDays(checkIn, 365)) return { error: "Choose a first day from today on, and a later day to reopen, within a year." };
  return attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const closed = await createClosure(tx as unknown as Db, parsed.data);
      const [room] = await linesFor(tx, [closed.id]);
      await record(tx, person, `Closed room ${room.number}`, `${formatDate(checkIn)} until ${formatDate(checkOut)}: ${parsed.data.reason}`);
    });
    return { done: "The room is closed for those nights." };
  });
}

export async function openRoom(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = idOf(form);
  if (!id.success) return missing;
  return attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const [row] = await tx.select({ booking: bookings, number: rooms.number }).from(bookedRooms)
        .innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id)).innerJoin(rooms, eq(bookedRooms.roomId, rooms.id)).where(eq(bookings.id, id.data));
      if (row?.booking.source !== "closure") throw new BookingError("That room isn't closed.");
      await cancelBooking(tx as unknown as Db, id.data, 0);
      await record(tx, person, `Reopened room ${row.number}`, `${formatDate(row.booking.checkIn)} until ${formatDate(row.booking.checkOut)}`);
    });
    return { done: "Open again." };
  });
}

/** True when the database refused a value that must be unique. */
const isDuplicate = (error: unknown) => (error as { cause?: { code?: string } })?.cause?.code === "23505";

/** Guests see room types and prices, so the public pages change with them. */
const refreshSite = () => revalidatePath("/", "layout");

const TypeForm = z.object({
  name: z.string().trim().min(2, "Enter a name.").max(60),
  description: z.string().trim().max(600),
  beds: z.string().trim().max(80),
  facilities: z.string().max(1000).transform((v) => v.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 20)),
  price: z.coerce.number().min(100, "Enter a price of ₹100 or more.").max(1_000_000),
  adults: z.coerce.number().int().min(1).max(9),
  children: z.coerce.number().int().min(0).max(9),
  sort: z.coerce.number().int().min(0).max(999),
});

/** Adds a room type, or changes one when the form carries its id. Its web address never changes, so old links keep working. */
export async function saveType(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const parsed = TypeForm.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { price, ...rest } = parsed.data;
  const values = { ...rest, pricePaise: Math.round(price * 100), bedding: form.get("bedding") === "on", active: form.get("active") === "on" };
  const id = idOf(form);
  const db = await getDb();
  await db.transaction(async (tx) => {
    if (!id.success) {
      const base = values.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "room";
      const taken = new Set((await tx.select({ slug: roomTypes.slug }).from(roomTypes)).map((t) => t.slug));
      let slug = base;
      for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
      const hall = form.get("hall") === "on"; // Fixed from the start: its bookings are for a day, not a night.
      await tx.insert(roomTypes).values({ ...values, slug, hall });
      return record(tx, person, `Added room type ${values.name}`, `${rupees(values.pricePaise)} ${per({ hall })}`);
    }
    const [old] = await tx.select().from(roomTypes).where(eq(roomTypes.id, id.data)).for("update");
    if (!old) return;
    await tx.update(roomTypes).set(values).where(eq(roomTypes.id, id.data));
    const yes = (v: boolean) => (v ? "yes" : "no");
    const detail = changes([
      ["name", old.name, values.name], ["price", rupees(old.pricePaise), rupees(values.pricePaise)], ["adults", old.adults, values.adults], ["children", old.children, values.children],
      ["extra bedding", yes(old.bedding), yes(values.bedding)], ["beds", old.beds, values.beds], ["description", old.description, values.description],
      ["facilities", old.facilities, values.facilities], ["order", old.sort, values.sort], ["on the website", yes(old.active), yes(values.active)],
    ]);
    if (detail) await record(tx, person, `Changed room type ${old.name}`, detail);
  });
  refreshSite();
  return { done: id.success ? "Saved." : `${values.name} added. Now add its photos and rooms.` };
}

export async function removeType(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = idOf(form);
  if (!id.success) return missing;
  const result = await attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const [type] = await tx.select().from(roomTypes).where(eq(roomTypes.id, id.data)).for("update");
      if (!type || type.removed) throw new BookingError(missing.error);
      const [left] = await tx.select({ n: count() }).from(rooms).where(and(eq(rooms.typeId, type.id), eq(rooms.removed, false)));
      if (left.n) throw new BookingError("Remove its rooms, or move them to another type, first.");
      await tx.update(roomTypes).set({ removed: true, active: false, channelRoomId: null }).where(eq(roomTypes.id, type.id)); // Old bookings still show its name.
      await record(tx, person, `Removed room type ${type.name}`);
    });
    return { done: "Removed." };
  });
  refreshSite();
  return result;
}

const RoomForm = z.object({ number: z.string().trim().regex(/^[A-Za-z0-9-]{1,10}$/, "Use up to 10 letters, numbers or dashes for the room number."), typeId: z.uuid("Choose a type.") });

/** Adds a room, or changes one when the form carries its id. */
export async function saveRoom(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const parsed = RoomForm.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const values = { ...parsed.data, active: form.get("active") === "on" };
  const id = idOf(form);
  const db = await getDb();
  const types = new Map((await db.select().from(roomTypes)).map((t) => [t.id, t]));
  const type = types.get(values.typeId);
  if (!type || type.removed) return { error: "Choose a type." };
  try {
    await db.transaction(async (tx) => {
      if (!id.success) {
        // A room that was taken away comes back with its old bookings.
        const [back] = await tx.update(rooms).set({ ...values, removed: false }).where(and(eq(rooms.number, values.number), eq(rooms.removed, true))).returning();
        if (!back) await tx.insert(rooms).values(values);
        return record(tx, person, `Added room ${values.number}`, type.name);
      }
      const [old] = await tx.select().from(rooms).where(eq(rooms.id, id.data)).for("update");
      if (!old) return;
      if (types.get(old.typeId)?.hall !== type.hall) throw new BookingError("A hall can't become a room, or a room a hall.");
      await tx.update(rooms).set(values).where(eq(rooms.id, id.data));
      const detail = changes([["number", old.number, values.number], ["type", types.get(old.typeId)?.name, type.name], ["on the website", old.active ? "yes" : "no", values.active ? "yes" : "no"]]);
      if (detail) await record(tx, person, `Changed room ${old.number}`, detail);
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: `There is already a room ${values.number}.` };
    if (error instanceof BookingError) return { error: error.message };
    throw error;
  }
  syncSoon();
  refreshSite();
  return { done: id.success ? "Saved." : `Room ${values.number} added.` };
}

export async function removeRoom(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = idOf(form);
  if (!id.success) return missing;
  const result = await attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const [room] = await tx.select().from(rooms).where(eq(rooms.id, id.data)).for("update"); // Nobody can book it while this decides.
      if (!room || room.removed) throw new BookingError(missing.error);
      const [next] = await tx.select({ checkIn: bookings.checkIn }).from(bookedRooms).innerJoin(bookings, eq(bookedRooms.bookingId, bookings.id))
        .where(and(eq(bookedRooms.roomId, room.id), inArray(bookings.status, ["held", "confirmed"]), gt(bookings.checkOut, today()))).orderBy(asc(bookings.checkIn)).limit(1);
      if (next) throw new BookingError(`Room ${room.number} has a booking from ${formatDate(next.checkIn)}. Move that guest to another room first.`);
      await tx.update(rooms).set({ removed: true, active: false }).where(eq(rooms.id, room.id)); // Old bookings still show its number.
      await record(tx, person, `Removed room ${room.number}`);
    });
    return { done: "Removed." };
  });
  refreshSite();
  return result;
}

const ExtrasForm = z.object({ bedding: rupeeAmount });

export async function saveExtras(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const parsed = ExtrasForm.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { bedding: beddingPaise } = parsed.data;
  await (await getDb()).transaction(async (tx) => {
    const old = await getExtras(tx);
    await tx.update(extras).set({ beddingPaise });
    const detail = changes([["extra bedding", rupees(old.beddingPaise), rupees(beddingPaise)]]);
    if (detail) await record(tx, person, "Changed the price of extra bedding", detail);
  });
  refresh();
  refreshSite();
  return { done: "Saved. New bookings use this price." };
}

const taxRate = z.coerce.number("Enter a rate.").min(0).max(100, "Enter a rate up to 100%.").transform((v) => Math.round(v * 100));

/** Only changes how the sales page splits its figures. Guests' prices stay the same. */
export async function saveTax(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const parsed = z.object({ room: taxRate, hall: taxRate }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { room: roomTax, hall: hallTax } = parsed.data;
  await (await getDb()).transaction(async (tx) => {
    const old = await getExtras(tx);
    await tx.update(extras).set({ roomTax, hallTax });
    const percent = (rate: number) => `${rate / 100}%`;
    const detail = changes([["rooms", percent(old.roomTax), percent(roomTax)], ["dining hall and food", percent(old.hallTax), percent(hallTax)]]);
    if (detail) await record(tx, person, "Changed the tax rates", detail);
  });
  refresh();
  return { done: "Saved." };
}

const SaleForm = z.object({
  day: z.string().refine((d) => isDate(d) && d <= today() && d >= "2020-01-01", "Choose a day up to today."),
  kind: z.enum(["room", "hall"]), amount: rupeeAmount, note: z.string().trim().max(200),
});

export async function addSale(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const parsed = SaleForm.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { amount: amountPaise, ...sale } = parsed.data;
  await (await getDb()).transaction(async (tx) => {
    await tx.insert(sales).values({ ...sale, amountPaise });
    await record(tx, person, "Added a sale", `${rupees(amountPaise)} on ${formatDate(sale.day)}${sale.note ? `, ${sale.note}` : ""}`);
  });
  refresh();
  return { done: `${rupees(amountPaise)} added.` };
}

export async function removeSale(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = idOf(form);
  if (!id.success) return missing;
  return attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const [sale] = await tx.delete(sales).where(eq(sales.id, id.data)).returning();
      if (!sale) throw new BookingError(missing.error);
      await record(tx, person, "Removed a sale", `${rupees(sale.amountPaise)} on ${formatDate(sale.day)}${sale.note ? `, ${sale.note}` : ""}`);
    });
    return { done: "Removed." };
  });
}

/** Swaps Beds24's one-day code for the lasting key, and shows it once. It belongs in the host's settings, so it isn't saved here. */
export async function connectChannels(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("owner");
  const code = z.string().trim().min(10).max(2000).safeParse(form.get("code"));
  if (!code.success) return { error: "Paste the whole code from Beds24." };
  try {
    const key = await makeKey(code.data);
    await record(await getDb(), person, "Made a key for Beds24");
    return { done: `In Vercel, add BEDS24_REFRESH_TOKEN with the value below, then redeploy. It is shown only once, so don't share it. ${key}` };
  } catch (error) {
    if (error instanceof ChannelError) return { error: error.message };
    throw error;
  }
}

/** Says which Beds24 room each of our types is. */
export async function matchTypes(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const db = await getDb();
  try {
    const theirs = new Map((await readRoomTypes()).map((r) => [r.id, r]));
    const types = await db.select().from(roomTypes).where(and(eq(roomTypes.hall, false), eq(roomTypes.removed, false)));
    const picked = types.map((type) => ({ type, to: Number(form.get(type.id)) || null }));
    const used = picked.flatMap((p) => p.to ?? []);
    if (used.some((id) => !theirs.has(id))) return { error: "One of those rooms isn't at Beds24 any more. Reload the page." };
    if (new Set(used).size !== used.length) return { error: "Match each Beds24 room to only one type here." };
    await db.transaction(async (tx) => {
      await tx.update(roomTypes).set({ channelRoomId: null }); // Two types may be swapping.
      for (const { type, to } of picked) if (to) await tx.update(roomTypes).set({ channelRoomId: to }).where(eq(roomTypes.id, type.id));
      const name = (id: number | null) => (id ? theirs.get(id)?.name ?? id : null);
      const detail = changes(picked.map(({ type, to }) => [type.name, name(type.channelRoomId), name(to)]));
      if (detail) await record(tx, person, "Matched rooms with travel sites", detail);
    });
  } catch (error) {
    if (error instanceof ChannelError) return { error: error.message };
    throw error;
  }
  syncSoon();
  refresh();
  return { done: "Saved." };
}

export async function syncNow(): Promise<FormState> {
  await requireStaff();
  const result = await syncChannels(await getDb());
  refresh();
  if (result === "failed") return { error: "That didn't work. The reason is above." };
  return { done: result === "busy" ? "It is already running, or has just finished." : "Up to date." };
}

const MAX_PHOTOS = 12;

/** One photo at a time; the browser sends several in turn. */
export async function addPhoto(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = idOf(form);
  const file = form.get("photo");
  const alt = z.string().trim().min(3, "Say what the photo shows.").max(200).safeParse(form.get("alt"));
  if (!id.success || !(file instanceof File) || !file.size) return { error: "Choose a photo." };
  if (!alt.success) return { error: alt.error.issues[0].message };
  const picture = await webPhoto(Buffer.from(await file.arrayBuffer()));
  if (!picture) return { error: "That file isn't a photo we can read. Use a JPG, PNG or WebP." };
  const result = await attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const [type] = await tx.select().from(roomTypes).where(eq(roomTypes.id, id.data)).for("update");
      if (!type) throw new BookingError(missing.error);
      const list = await tx.select({ sort: photos.sort }).from(photos).where(eq(photos.typeId, type.id));
      if (list.length >= MAX_PHOTOS) throw new BookingError(`A room can have up to ${MAX_PHOTOS} photos. Delete one first.`);
      await tx.insert(photos).values({ ...picture, typeId: type.id, alt: alt.data, sort: Math.max(0, ...list.map((p) => p.sort)) + 1 });
      await record(tx, person, `Added a photo to ${type.name}`, alt.data);
    });
    return { done: "Photo added." };
  });
  refreshSite();
  return result;
}

/** Makes a photo the main one, or deletes it. */
export async function changePhoto(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = idOf(form);
  const what = z.enum(["first", "delete"]).safeParse(form.get("do"));
  if (!id.success || !what.success) return missing;
  const result = await attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const [photo] = await tx.select({ id: photos.id, alt: photos.alt, typeId: photos.typeId, name: roomTypes.name }).from(photos).innerJoin(roomTypes, eq(photos.typeId, roomTypes.id)).where(eq(photos.id, id.data));
      if (!photo) throw new BookingError(missing.error);
      if (what.data === "delete") await tx.delete(photos).where(eq(photos.id, photo.id));
      else {
        const [lowest] = await tx.select({ sort: photos.sort }).from(photos).where(and(eq(photos.typeId, photo.typeId), ne(photos.id, photo.id))).orderBy(asc(photos.sort)).limit(1);
        if (lowest) await tx.update(photos).set({ sort: lowest.sort - 1 }).where(eq(photos.id, photo.id));
      }
      await record(tx, person, what.data === "delete" ? `Deleted a photo of ${photo.name}` : `Changed the main photo of ${photo.name}`, photo.alt);
    });
    return { done: what.data === "delete" ? "Deleted." : "This is now the main photo." };
  });
  refreshSite();
  return result;
}

const optional = (schema: z.ZodType<number>) => z.union([z.literal("").transform(() => null), schema]);

const CouponForm = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, "Use 3 to 30 letters, numbers or dashes for the code."),
  kind: z.enum(["percent", "fixed"]),
  value: z.coerce.number().min(1, "Enter a discount of 1 or more.").max(1_000_000),
  min: optional(rupeeAmount),
  maxDiscount: optional(rupeeAmount),
  expiresOn: z.string().refine((v) => v === "" || isDate(v), "Enter a valid last day.").transform((v) => v || null),
  usageLimit: optional(z.coerce.number().int().min(1).max(1_000_000)),
  perCustomerLimit: optional(z.coerce.number().int().min(1).max(1000)),
}).refine((c) => c.kind === "fixed" || (Number.isInteger(c.value) && c.value <= 100), "Enter a whole percentage from 1 to 100.");

export async function saveCoupon(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const parsed = CouponForm.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { min, maxDiscount, value, ...rest } = parsed.data;
  const values = {
    ...rest, minPaise: min ?? 0, maxDiscountPaise: maxDiscount, active: form.get("active") === "on",
    value: rest.kind === "fixed" ? Math.round(value * 100) : value,
  };
  const id = z.uuid().safeParse(form.get("id"));
  const db = await getDb();
  const terms = (c: Pick<Coupon, "kind" | "value">) => (c.kind === "percent" ? `${c.value}%` : rupees(c.value));
  try {
    await db.transaction(async (tx) => {
      if (!id.success) {
        await tx.insert(coupons).values(values);
        return record(tx, person, `Added coupon ${values.code}`, `${terms(values)} off`);
      }
      const [old] = await tx.select().from(coupons).where(eq(coupons.id, id.data)).for("update");
      if (!old) return;
      await tx.update(coupons).set(values).where(eq(coupons.id, id.data));
      const money = (paise: number | null) => (paise ? rupees(paise) : null);
      const detail = changes([
        ["code", old.code, values.code], ["discount", terms(old), terms(values)], ["smallest total", money(old.minPaise), money(values.minPaise)],
        ["largest discount", money(old.maxDiscountPaise), money(values.maxDiscountPaise)], ["last day", old.expiresOn, values.expiresOn], ["total uses", old.usageLimit, values.usageLimit],
        ["uses for each guest", old.perCustomerLimit, values.perCustomerLimit], ["switched on", old.active ? "yes" : "no", values.active ? "yes" : "no"],
      ]);
      if (detail) await record(tx, person, `Changed coupon ${old.code}`, detail);
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: `There is already a coupon ${values.code}.` };
    throw error;
  }
  refresh();
  return { done: id.success ? "Saved." : `${values.code} added.` };
}

export async function deleteCoupon(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Coupon not found." };
  const db = await getDb();
  const [used] = await db.select({ n: count() }).from(bookings).where(eq(bookings.couponId, id.data));
  if (used.n) return { error: "Bookings have used this coupon, so it stays on record. Switch it off instead." };
  await db.transaction(async (tx) => {
    const [gone] = await tx.delete(coupons).where(eq(coupons.id, id.data)).returning();
    if (gone) await record(tx, person, `Deleted coupon ${gone.code}`);
  });
  refresh();
  return { done: "Deleted." };
}
