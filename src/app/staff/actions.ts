"use server";

import { eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { emails, roomTypes } from "@/db/schema";
import { BookingError, cancelBooking, createBooking, finishCancellation } from "@/lib/bookings";
import { stayProblem } from "@/lib/dates";
import { deliver } from "@/lib/email";
import { refundPayment } from "@/lib/payments";
import { allow } from "@/lib/rate-limit";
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

export async function cancel(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Booking not found." };
  const refund = form.get("refund") === "yes";
  const db = await getDb();
  let result: FormState;
  try {
    const booking = await cancelBooking(db, id.data, refund);
    if (refund) {
      try {
        await finishCancellation(db, booking.id, await refundPayment(booking.paymentId!, booking.paymentProvider));
        result = { done: "Cancelled and refunded." };
      } catch (error) {
        console.error("Refund failed", error);
        await finishCancellation(db, booking.id, "failed");
        result = { error: "The booking is cancelled, but the refund didn't go through. Check Razorpay, then try again." };
      }
    } else {
      await finishCancellation(db, booking.id, "none");
      result = { done: "Cancelled." };
    }
    await deliver(db, booking.id);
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
  roomTypeId: z.string().min(1),
  checkIn: z.string(),
  checkOut: z.string(),
  rooms: z.coerce.number().int().min(1).max(50),
  guests: z.coerce.number().int().min(1).max(100),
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
    await createBooking(await getDb(), parsed.data, "staff");
  } catch (error) {
    if (error instanceof BookingError) return { error: error.message };
    throw error;
  }
  redirect("/staff");
}

const Room = z.object({
  id: z.string().min(1),
  price: z.coerce.number().min(1, "Enter a price.").max(1_000_000),
  inventory: z.coerce.number().int().min(0).max(200),
  maxGuests: z.coerce.number().int().min(1).max(20),
});

export async function saveRoom(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const parsed = Room.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { id, price, inventory, maxGuests } = parsed.data;
  await (await getDb())
    .update(roomTypes)
    .set({ pricePaise: Math.round(price * 100), inventory, maxGuests, active: form.get("active") === "on" })
    .where(eq(roomTypes.id, id));
  revalidatePath("/staff/rooms");
  return { done: "Saved." };
}
