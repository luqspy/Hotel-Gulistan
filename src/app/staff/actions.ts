"use server";

import { count, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { bookings, coupons, emails, rooms } from "@/db/schema";
import { BookingError, cancelBooking, claimRefund, createStaffBooking, finishRefund } from "@/lib/bookings";
import { isDate, stayProblem } from "@/lib/dates";
import { deliver } from "@/lib/email";
import { refundPayment } from "@/lib/payments";
import { allow } from "@/lib/rate-limit";
import { photoChoices } from "@/lib/rooms";
import { requireStaff, signIn, signOut } from "@/lib/staff";

export type FormState = { error?: string; done?: string };

export async function login(_: FormState, form: FormData): Promise<FormState> {
  if (!(await allow(await getDb(), "staff-login", 10, 15))) return { error: "Too many attempts. Wait 15 minutes and try again." };
  if (!(await signIn(String(form.get("password") ?? "")))) return { error: "That password isn't right." };
  redirect("/staff");
}

export async function logout() {
  await signOut();
  redirect("/staff/login");
}

/** Sends one payment back. Returns false if Razorpay refused, leaving it on the list to retry. */
async function sendRefund(db: Db, id: string) {
  const payment = await claimRefund(db, id);
  try {
    const sent = await refundPayment(payment.paymentId!);
    await finishRefund(db, id, sent);
    return { ok: true, done: sent.done, bookingId: payment.bookingId };
  } catch (error) {
    console.error("Refund failed", error);
    await finishRefund(db, id, "failed");
    return { ok: false, done: false, bookingId: payment.bookingId };
  }
}

export async function cancel(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Booking not found." };
  const db = await getDb();
  let result: FormState = { done: "Cancelled." };
  try {
    const owed = await cancelBooking(db, id.data, form.get("refund") === "yes");
    const sent = [];
    for (const payment of owed) sent.push(await sendRefund(db, payment.id));
    if (sent.some((r) => !r.ok)) result = { error: "The booking is cancelled, but a refund didn't go through. Check Razorpay, then try again under Refunds to settle." };
    else if (sent.length) result = { done: sent.every((r) => r.done) ? "Cancelled and refunded." : "Cancelled. Razorpay is processing the refund." };
    await deliver(db, id.data);
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    result = { error: error.message };
  }
  revalidatePath("/staff");
  return result;
}

export async function refund(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Payment not found." };
  const db = await getDb();
  let result: FormState;
  try {
    const { ok, done, bookingId } = await sendRefund(db, id.data);
    await deliver(db, bookingId);
    result = ok ? { done: done ? "Refunded." : "Razorpay is processing the refund." } : { error: "The refund didn't go through. Check Razorpay, then try again." };
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    result = { error: error.message };
  }
  revalidatePath("/staff");
  return result;
}

export async function retryEmails() {
  await requireStaff();
  const db = await getDb();
  const waiting = await db.selectDistinct({ id: emails.bookingId }).from(emails).where(inArray(emails.status, ["pending", "failed"])).limit(20);
  for (const { id } of waiting) await deliver(db, id);
  revalidatePath("/staff");
}

const NewBooking = z.object({
  roomId: z.uuid("Choose a room."),
  checkIn: z.string(),
  checkOut: z.string(),
  guests: z.coerce.number().int().min(1).max(20),
  guestName: z.string().trim().min(2, "Enter a name or a reason.").max(100),
  phone: z.string().trim().max(25).transform((v) => v || undefined),
  notes: z.string().trim().max(500).transform((v) => v || undefined),
});

export async function addBooking(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const parsed = NewBooking.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const problem = stayProblem(parsed.data.checkIn, parsed.data.checkOut);
  if (problem) return { error: problem };
  try {
    await createStaffBooking(await getDb(), parsed.data);
  } catch (error) {
    if (error instanceof BookingError) return { error: error.message };
    throw error;
  }
  redirect("/staff");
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
  await requireStaff();
  const parsed = Room.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { price, ...rest } = parsed.data;
  const values = { ...rest, pricePaise: Math.round(price * 100), active: form.get("active") === "on" };
  const id = z.uuid().safeParse(form.get("id"));
  const db = await getDb();
  try {
    if (id.success) await db.update(rooms).set(values).where(eq(rooms.id, id.data));
    else await db.insert(rooms).values(values);
  } catch (error) {
    if (isDuplicate(error)) return { error: `There is already a room ${values.number}.` };
    throw error;
  }
  revalidatePath("/", "layout");
  return { done: id.success ? "Saved." : `Room ${values.number} added.` };
}

const optional = (schema: z.ZodType<number>) => z.union([z.literal("").transform(() => null), schema]);
const rupeeAmount = z.coerce.number().min(1).max(1_000_000).transform((v) => Math.round(v * 100));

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
  await requireStaff();
  const parsed = CouponForm.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { min, maxDiscount, value, ...rest } = parsed.data;
  const values = {
    ...rest, minPaise: min ?? 0, maxDiscountPaise: maxDiscount, active: form.get("active") === "on",
    value: rest.kind === "fixed" ? Math.round(value * 100) : value,
  };
  const id = z.uuid().safeParse(form.get("id"));
  const db = await getDb();
  try {
    if (id.success) await db.update(coupons).set(values).where(eq(coupons.id, id.data));
    else await db.insert(coupons).values(values);
  } catch (error) {
    if (isDuplicate(error)) return { error: `There is already a coupon ${values.code}.` };
    throw error;
  }
  revalidatePath("/staff/coupons");
  return { done: id.success ? "Saved." : `${values.code} added.` };
}

export async function deleteCoupon(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Coupon not found." };
  const db = await getDb();
  const [used] = await db.select({ n: count() }).from(bookings).where(eq(bookings.couponId, id.data));
  if (used.n) return { error: "Bookings have used this coupon, so it stays on record. Switch it off instead." };
  await db.delete(coupons).where(eq(coupons.id, id.data));
  revalidatePath("/staff/coupons");
  return { done: "Deleted." };
}
