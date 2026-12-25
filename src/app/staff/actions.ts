"use server";

import { count, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { bookings, coupons, emails, payments, rooms, type Coupon, type Staff } from "@/db/schema";
import { BookingError, cancelBooking, claimRefund, createClosure, createStaffBooking, editBooking, finishRefund, recordDeskPayment, settleDeskRefund, voidDeskPayment } from "@/lib/bookings";
import { addDays, formatDate, isDate, stayProblem, today } from "@/lib/dates";
import { deliver } from "@/lib/email";
import { rupees } from "@/lib/format";
import { refundPayment } from "@/lib/payments";
import { REFUND_SHARES, refundOf, type RefundShare } from "@/lib/refunds";
import { photoChoices } from "@/lib/rooms";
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
  roomId: z.uuid("Choose a room."),
  checkIn: z.string(),
  checkOut: z.string(),
  guests: z.coerce.number().int().min(1).max(20),
  guestName: z.string().trim().min(2, "Enter the guest's name.").max(100),
  phone: maybe(25),
  notes: maybe(500),
  total: z.union([z.literal("").transform(() => 0), rupeeAmount]),
});

export async function addBooking(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff();
  const parsed = NewBooking.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { total, ...input } = parsed.data;
  const problem = stayProblem(input.checkIn, input.checkOut);
  if (problem) return { error: problem };
  let id = "";
  const result = await attempt(async () => {
    await (await getDb()).transaction(async (tx) => {
      const booking = await createStaffBooking(tx as unknown as Db, { ...input, totalPaise: total });
      id = booking.id;
      await record(tx, person, "Added a booking", `${booking.reference}, ${formatDate(booking.checkIn)} to ${formatDate(booking.checkOut)}${total ? `, ${rupees(total)}` : ""}`, id);
    });
    return {};
  });
  if (result.error) return result;
  redirect(`/staff/bookings/${id}`);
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
      const [room] = await tx.select().from(rooms).where(eq(rooms.id, closed.roomId));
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
      const [row] = await tx.select({ booking: bookings, number: rooms.number }).from(bookings).innerJoin(rooms, eq(bookings.roomId, rooms.id)).where(eq(bookings.id, id.data));
      if (row?.booking.source !== "closure") throw new BookingError("That room isn't closed.");
      await cancelBooking(tx as unknown as Db, id.data, 0);
      await record(tx, person, `Reopened room ${row.number}`, `${formatDate(row.booking.checkIn)} until ${formatDate(row.booking.checkOut)}`);
    });
    return { done: "Open again." };
  });
}

/** True when the database refused a value that must be unique. */
const isDuplicate = (error: unknown) => (error as { cause?: { code?: string } })?.cause?.code === "23505";

const Room = z.object({
  number: z.string().trim().regex(/^[A-Za-z0-9-]{1,10}$/, "Use up to 10 letters, numbers or dashes for the room number."),
  name: z.string().trim().min(2, "Enter a room name.").max(80),
  description: z.string().trim().max(600),
  facilities: z.string().max(1000).transform((v) => v.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 20)),
  price: z.coerce.number().min(100, "Enter a price of ₹100 or more.").max(1_000_000),
  maxGuests: z.coerce.number().int().min(1).max(20),
  photoSet: z.string().transform((v) => (photoChoices.some((c) => c.key === v) ? v : null)),
  sort: z.coerce.number().int().min(0).max(999),
});

/** Adds a room, or changes one when the form carries its id. */
export async function saveRoom(_: FormState, form: FormData): Promise<FormState> {
  const person = await requireStaff("manager");
  const parsed = Room.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { price, ...rest } = parsed.data;
  const values = { ...rest, pricePaise: Math.round(price * 100), active: form.get("active") === "on" };
  const id = z.uuid().safeParse(form.get("id"));
  const db = await getDb();
  try {
    await db.transaction(async (tx) => {
      if (!id.success) {
        await tx.insert(rooms).values(values);
        return record(tx, person, `Added room ${values.number}`, `${values.name}, ${rupees(values.pricePaise)} a night`);
      }
      const [old] = await tx.select().from(rooms).where(eq(rooms.id, id.data)).for("update");
      if (!old) return;
      await tx.update(rooms).set(values).where(eq(rooms.id, id.data));
      const detail = changes([
        ["number", old.number, values.number], ["name", old.name, values.name], ["price", rupees(old.pricePaise), rupees(values.pricePaise)],
        ["most guests", old.maxGuests, values.maxGuests], ["description", old.description, values.description], ["facilities", old.facilities, values.facilities],
        ["photos", old.photoSet, values.photoSet], ["order", old.sort, values.sort], ["on the website", old.active ? "yes" : "no", values.active ? "yes" : "no"],
      ]);
      if (detail) await record(tx, person, `Changed room ${old.number}`, detail);
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: `There is already a room ${values.number}.` };
    throw error;
  }
  revalidatePath("/", "layout");
  return { done: id.success ? "Saved." : `Room ${values.number} added.` };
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
