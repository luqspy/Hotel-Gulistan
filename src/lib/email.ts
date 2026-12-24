import { and, eq, inArray } from "drizzle-orm";
import { Resend } from "resend";
import type { Db } from "@/db";
import { emails, type Booking } from "@/db/schema";
import { formatDate, nightsBetween } from "./dates";
import { localMode, siteUrl } from "./env";
import { plural, rupees } from "./format";
import { hotel } from "./hotel";

type Kind = "confirmed" | "needs_refund" | "cancelled";
type Message = { subject: string; heading: string; intro: string };

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function guestMessage(b: Booking, kind: Kind): Message {
  if (kind === "confirmed") {
    return {
      subject: `Your stay is booked: ${b.reference}`,
      heading: "Your stay is booked",
      intro: `Thank you, ${b.guestName}. We have your payment and your room is reserved. Please arrive before ${hotel.latestArrival}.`,
    };
  }
  if (kind === "needs_refund") {
    return {
      subject: `We couldn't confirm your room: ${b.reference}`,
      heading: "We couldn't confirm your room",
      intro: `Sorry, ${b.guestName}. Your payment reached us after the room had been taken by another guest. You don't have a booking for these dates. Reception will refund your payment in full. Call us if you'd like help finding another room.`,
    };
  }
  return {
    subject: `Your booking is cancelled: ${b.reference}`,
    heading: "Your booking is cancelled",
    intro:
      b.refundStatus === "done"
        ? `${b.guestName}, your booking is cancelled and we have sent a refund of ${rupees(b.totalPaise)} to the way you paid. Your bank decides how soon it appears.`
        : `${b.guestName}, your booking is cancelled. If you have a question about your payment, please call reception.`,
  };
}

function staffMessage(b: Booking, kind: Kind): Message {
  const who = `${b.guestName} · ${b.phone ?? "no phone"} · ${b.email ?? "no email"}`;
  const notes = b.notes ? ` Guest's note: ${b.notes}` : "";
  return kind === "confirmed"
    ? { subject: `New booking ${b.reference}: ${formatDate(b.checkIn)}`, heading: "New booking, paid", intro: who + notes }
    : {
        subject: `Refund needed: ${b.reference}`,
        heading: "Refund needed",
        intro: `This guest paid after the hold ran out and the room was already sold. Open the staff page to refund them. ${who}`,
      };
}

function render(b: Booking, roomName: string, m: Message, link: { label: string; url: string }) {
  const rows: [string, string][] = [
    ["Reference", b.reference],
    ["Room", b.rooms > 1 ? `${roomName} × ${b.rooms}` : roomName],
    ["Check-in", formatDate(b.checkIn)],
    ["Check-out", `${formatDate(b.checkOut)} (${plural(nightsBetween(b.checkIn, b.checkOut), "night")})`],
    ["Guests", String(b.guests)],
    ["Total", `${rupees(b.totalPaise)}, taxes included`],
  ];
  const address = `${hotel.street}, ${hotel.area}, ${hotel.region}`;
  const phones = hotel.phones.map((p) => p.label).join(" or ");
  const text = [m.heading, "", m.intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `${link.label}: ${link.url}`, "", hotel.name, address, phones].join("\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#eef5f9;font-family:Arial,Helvetica,sans-serif;color:#1f1b5c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#1f1b5c;color:#ffe08a;padding:20px 28px;font-size:18px;font-weight:bold">${hotel.name}</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 12px;font-size:24px">${escape(m.heading)}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.55">${escape(m.intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px">
${rows.map(([k, v]) => `<tr><td style="padding:9px 0;border-top:1px solid #dbe6ed;color:#565380">${k}</td><td align="right" style="padding:9px 0;border-top:1px solid #dbe6ed;font-weight:bold">${escape(v)}</td></tr>`).join("\n")}
</table>
<p style="margin:24px 0"><a href="${link.url}" style="display:inline-block;background:#b01e30;color:#fff;text-decoration:none;padding:13px 22px;border-radius:8px;font-weight:bold">${link.label}</a></p>
<p style="margin:0;font-size:14px;line-height:1.55;color:#565380">${escape(address)}<br>${phones}<br><a href="${hotel.maps}" style="color:#1f1b5c">Open in Google Maps</a></p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject: m.subject, html, text };
}

/** Call inside the transaction that changes the booking, then call deliver() after it commits. */
export async function queueBookingEmails(tx: Pick<Db, "insert">, b: Booking, roomName: string, kind: Kind) {
  const rows: (typeof emails.$inferInsert)[] = [];
  if (b.email) {
    const link = { label: "View your booking", url: `${siteUrl()}/booking/${b.token}` };
    rows.push({ bookingId: b.id, kind: `guest-${kind}`, recipient: b.email, ...render(b, roomName, guestMessage(b, kind), link) });
  }
  const staff = process.env.HOTEL_EMAIL;
  if (staff && kind !== "cancelled") {
    const link = { label: "Open staff page", url: `${siteUrl()}/staff` };
    rows.push({ bookingId: b.id, kind: `staff-${kind}`, recipient: staff, ...render(b, roomName, staffMessage(b, kind), link) });
  }
  if (rows.length) await tx.insert(emails).values(rows).onConflictDoNothing();
}

/** Sends whatever is unsent for a booking. Never throws: failures are kept for staff to retry. */
export async function deliver(db: Db, bookingId: string) {
  try {
    const waiting = await db
      .select()
      .from(emails)
      .where(and(eq(emails.bookingId, bookingId), inArray(emails.status, ["pending", "failed"])));
    for (const email of waiting) {
      try {
        const status = await send(email);
        await db.update(emails).set({ status, error: null, sentAt: new Date() }).where(eq(emails.id, email.id));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Email ${email.id} failed: ${message}`);
        await db.update(emails).set({ status: "failed", error: message }).where(eq(emails.id, email.id));
      }
    }
  } catch (error) {
    console.error("Could not process emails", error);
  }
}

async function send(email: typeof emails.$inferSelect): Promise<"sent" | "saved"> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (!localMode()) throw new Error("RESEND_API_KEY is not set");
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(".data/outbox", { recursive: true });
    await writeFile(`.data/outbox/${email.kind}-${email.id.slice(0, 8)}.html`, email.html);
    return "saved";
  }
  if (!process.env.EMAIL_FROM) throw new Error("EMAIL_FROM is not set");
  const { error } = await new Resend(key).emails.send(
    {
      from: process.env.EMAIL_FROM,
      to: email.recipient,
      replyTo: process.env.HOTEL_EMAIL || undefined,
      subject: email.subject,
      html: email.html,
      text: email.text,
    },
    { idempotencyKey: email.id }, // The same email is never sent twice if a retry overlaps.
  );
  if (error) throw new Error(error.message);
  return "sent";
}
