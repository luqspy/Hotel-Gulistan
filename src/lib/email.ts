import { and, eq, inArray } from "drizzle-orm";
import { Resend } from "resend";
import type { Db } from "@/db";
import { emails, type Booking, type Coupon, type Payment } from "@/db/schema";
import { formatDate, nightsBetween } from "./dates";
import { localMode, siteUrl } from "./env";
import { plural, rupees } from "./format";
import { brand, hotel } from "./hotel";
import { refundOf } from "./refunds";
import { placesIn, roomDetails, roomLabel, roomNames, type RoomLine } from "./rooms";
import { confirmationPdf, receiptPdf, receivedPayments } from "./pdf";

type Kind = "confirmed" | "balance" | "refund_due" | "cancelled" | "refunded";
/** nextCoupon is what this booking earned for the next stay. */
type Details = { booking: Booking; rooms: RoomLine[]; paidPaise: number; nextCoupon?: Coupon };
type Letter = { subject: string; html: string; text: string };
type Message = { subject: string; heading: string; intro: string };

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const balanceOf = ({ booking: b, paidPaise }: Details) => (b.status === "confirmed" ? b.totalPaise - paidPaise : 0);

function guestMessage(d: Details, kind: Kind, payment?: Payment): Message {
  const { booking: b } = d;
  const amount = payment ? rupees(payment.amountPaise) : "";
  const balance = balanceOf(d);
  const { what, are } = placesIn(d.rooms);
  switch (kind) {
    case "confirmed":
      return {
        subject: balance ? `Your ${what} ${are} reserved: ${b.reference}` : `Your stay is booked: ${b.reference}`,
        heading: balance ? `Your ${what} ${are} reserved` : "Your stay is booked",
        intro: `Thank you, ${b.guestName}. We have your ${balance ? `advance of ${amount}` : "payment"} and the ${what} ${are} yours. ${balance ? `You can pay the remaining ${rupees(balance)} online from your booking page, or in cash on the day you arrive. ` : ""}Your confirmation and receipt are attached. Please arrive before ${hotel.latestArrival} and check out by ${hotel.checkOutBy}.`,
      };
    case "balance":
      return { subject: `Your stay is fully paid: ${b.reference}`, heading: "Your stay is fully paid", intro: `Thank you, ${b.guestName}. We have your ${amount}, and there is nothing left to pay for the stay. Your updated confirmation and receipt are attached.` };
    case "refund_due":
      return b.status === "confirmed"
        ? { subject: `You paid twice: ${b.reference}`, heading: "You paid twice", intro: `${b.guestName}, we received an extra payment of ${amount}. Your booking is safe, and reception will refund the extra payment in full.` }
        : { subject: `We couldn't confirm your booking: ${b.reference}`, heading: "We couldn't confirm your booking", intro: `Sorry, ${b.guestName}. Your payment of ${amount} reached us, but by then we could no longer keep the booking. You don't have a booking for these dates. Reception will refund you in full. Call us if you'd like help finding another room.` };
    case "cancelled":
      return { subject: `Your booking is cancelled: ${b.reference}`, heading: "Your booking is cancelled", intro: `${b.guestName}, your booking is cancelled. If a refund is due, we'll email you again when it's sent.${d.nextCoupon ? ` The coupon that came with it, ${d.nextCoupon.code}, no longer works.` : ""}` };
    case "refunded": {
      const part = refundOf(payment!) < payment!.amountPaise;
      const sum = part ? `${rupees(refundOf(payment!))} of your ${amount}` : `your ${amount}`;
      const why = part ? " This follows our cancellation policy." : "";
      return { subject: `${payment?.method === "razorpay" ? "Your refund is on its way" : "You have been refunded"}: ${b.reference}`, heading: payment?.method === "razorpay" ? "Your refund is on its way" : "You have been refunded", intro: payment?.method === "razorpay" ? `${b.guestName}, we have refunded ${sum} to the way you paid.${why} Your bank decides how soon it appears.` : `${b.guestName}, reception has refunded ${sum}.${why}` };
    }
  }
}

function staffMessage(d: Details, kind: "confirmed" | "balance" | "refund_due", payment?: Payment): Message {
  const { booking: b } = d;
  const amount = payment ? rupees(payment.amountPaise) : "";
  const who = `${b.guestName} · ${b.phone ?? "no phone"} · ${b.email ?? "no email"}`;
  const notes = b.notes ? ` Guest's note: ${b.notes}` : "";
  if (kind === "confirmed") {
    return { subject: `New booking ${b.reference}: ${roomNames(d.rooms)}, ${formatDate(b.checkIn)}`, heading: balanceOf(d) ? "New reservation, advance paid" : "New booking, paid in full", intro: who + notes };
  }
  if (kind === "balance") return { subject: `Balance paid: ${b.reference}`, heading: "Balance paid", intro: `${amount} received. ${who}` };
  return { subject: `Refund needed: ${b.reference}`, heading: "Refund needed", intro: `We owe this guest ${amount}. Open the staff page to refund them. ${who}` };
}

const moneyStatus = { confirmed: "", balance: "Paid in full", refund_due: "To be refunded", cancelled: "Cancelled", refunded: "Refunded" };

function render(d: Details, kind: Kind, m: Message, link: { label: string; url: string }, payment: Payment | undefined, forStaff: boolean) {
  const { booking: b, rooms, nextCoupon } = d;
  const balance = balanceOf(d);
  const rows: [string, string][] = [
    ["Booking reference", b.reference],
    ["Guest", b.guestName],
    // Only staff see the numbers on the doors.
    ...rooms.map((r, i): [string, string] => [r.hall ? "Hall" : rooms.filter((x) => !x.hall).length > 1 ? `Room ${i + 1}` : "Room", [forStaff ? roomLabel(r) : r.name, roomDetails(r)].filter(Boolean).join(", ")]),
    ["Check-in", formatDate(b.checkIn)],
    ["Check-out", `${formatDate(b.checkOut)} (${plural(nightsBetween(b.checkIn, b.checkOut), "night")})`],
    ...(b.guests ? [["Guests", String(b.guests)] as [string, string]] : []),
    ...(b.discountPaise ? [[`Coupon ${b.couponCode}`, `−${rupees(b.discountPaise)}`] as [string, string]] : []),
    ["Total", `${rupees(b.totalPaise)}, taxes included`],
    ...(b.status === "confirmed" ? [["Paid", rupees(d.paidPaise)] as [string, string]] : []),
    ...(b.status === "confirmed" ? [["Still to pay", rupees(balance)] as [string, string]] : []),
    ["Payment status", (kind === "refunded" && refundOf(payment!) < payment!.amountPaise ? "Part refunded" : moneyStatus[kind]) || (balance ? "Advance paid" : "Paid in full")],
    ...(kind === "confirmed" && nextCoupon && !forStaff ? [[`${nextCoupon.value}% off your next stay`, `${nextCoupon.code}, use it by ${formatDate(nextCoupon.expiresOn!)}`] as [string, string]] : []),
    ...(payment?.paymentId ? [["Transaction reference", payment.paymentId] as [string, string]] : []),
  ];
  return layout(m, rows, link);
}

function layout(m: Message, rows: [string, string][], link?: { label: string; url: string }): Letter {
  const address = `${hotel.street}, ${hotel.area}, ${hotel.region}`;
  const phones = hotel.phones.map((p) => p.label).join(" or ");
  const text = [m.heading, "", m.intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", ...(link ? [`${link.label}: ${link.url}`, ""] : []), hotel.name, address, phones].join("\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:${brand.page};font-family:Arial,Helvetica,sans-serif;color:${brand.ink}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:20px;overflow:hidden">
<tr><td style="background:${brand.ink};color:${brand.accent};padding:20px 28px;font-size:18px;font-weight:bold">${hotel.name}</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 12px;font-size:24px">${escape(m.heading)}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.55">${escape(m.intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px">
${rows.map(([k, v]) => `<tr><td style="padding:9px 0;border-top:1px solid ${brand.line};color:${brand.muted}">${k}</td><td align="right" style="padding:9px 0;border-top:1px solid ${brand.line};font-weight:bold">${escape(v)}</td></tr>`).join("\n")}
</table>
${link ? `<p style="margin:24px 0"><a href="${link.url}" style="display:inline-block;background:${brand.button};color:#fff;text-decoration:none;padding:13px 24px;border-radius:14px;font-weight:bold">${link.label}</a></p>` : ""}
<p style="margin:0;font-size:14px;line-height:1.55;color:${brand.muted}">${escape(address)}<br>${phones}<br><a href="${hotel.maps}" style="color:${brand.ink}">Open in Google Maps</a></p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject: m.subject, html, text };
}

/** Call inside the transaction that changes the booking, then call deliver() after it commits. */
export async function queueEmails(tx: Pick<Db, "insert">, d: Details, kind: Kind, payment?: Payment) {
  const { booking: b } = d;
  // A booking can have more than one refund, so those emails are told apart by payment.
  const name = kind === "refund_due" || kind === "refunded" ? `${kind}-${payment!.id}` : kind;
  const rows: (typeof emails.$inferInsert)[] = [];
  if (b.email) {
    const link = { label: "View your booking", url: `${siteUrl()}/booking/${b.token}` };
    rows.push({ bookingId: b.id, kind: `guest-${name}`, recipient: b.email, ...render(d, kind, guestMessage(d, kind, payment), link, payment, false) });
  }
  const staff = process.env.HOTEL_EMAIL;
  if (staff && kind !== "cancelled" && kind !== "refunded") {
    const link = { label: "Open booking", url: `${siteUrl()}/staff/bookings/${b.id}` };
    rows.push({ bookingId: b.id, kind: `staff-${name}`, recipient: staff, ...render(d, kind, staffMessage(d, kind, payment), link, payment, true) });
  }
  if (rows.length) await tx.insert(emails).values(rows).onConflictDoNothing();
}

type Attachment = { filename: string; content: Buffer };

/** Built from the database when the email goes out, never from anything the browser sent. */
async function attachments(db: Db, email: typeof emails.$inferSelect): Promise<Attachment[]> {
  if (email.kind !== "guest-confirmed" && email.kind !== "guest-balance") return [];
  const { findById } = await import("./bookings"); // bookings.ts imports this file
  const details = await findById(db, email.bookingId);
  if (!details || details.booking.status !== "confirmed") return [];
  const { reference } = details.booking;
  const payment = receivedPayments(details.payments).findLast((p) => p.status === "paid" && (p.kind === "balance") === (email.kind === "guest-balance"));
  return [
    { filename: `${reference}-confirmation.pdf`, content: await confirmationPdf(details) },
    ...(payment ? [{ filename: `${reference}-receipt.pdf`, content: await receiptPdf(details, payment) }] : []),
  ];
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
        const status = await send({ ...email, name: email.kind, files: await attachments(db, email) });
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

/** Not kept in the database, because it contains the code. */
export async function sendLoginCode(recipient: string, code: string, minutes: number) {
  const letter = layout({
    subject: `${code} is your Hotel Gulistan sign-in code`,
    heading: "Your sign-in code",
    intro: `Enter this code to see your bookings. It works once, for ${minutes} minutes. If you didn't ask for it, ignore this email and don't share the code with anyone.`,
  }, [["Code", code]]);
  await send({ id: crypto.randomUUID(), name: "sign-in-code", recipient, ...letter });
}

/** Something for staff to look at that isn't a booking of ours yet, so it isn't kept in the database either. */
export async function sendNotice(subject: string, intro: string, rows: [string, string][], path: string) {
  const recipient = process.env.HOTEL_EMAIL;
  if (!recipient) return;
  await send({ id: crypto.randomUUID(), name: "staff-notice", recipient, ...layout({ subject, heading: "Please check this", intro }, rows, { label: "Open the staff page", url: `${siteUrl()}${path}` }) });
}

type Outgoing = Letter & { id: string; name: string; recipient: string; files?: Attachment[] };

async function send(email: Outgoing): Promise<"sent" | "saved"> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (!localMode()) throw new Error("RESEND_API_KEY is not set");
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(".data/outbox", { recursive: true });
    const path = `.data/outbox/${email.name}-${email.id.slice(0, 8)}`;
    await writeFile(`${path}.html`, email.html);
    for (const file of email.files ?? []) await writeFile(`${path}-${file.filename}`, file.content);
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
      attachments: email.files,
    },
    { idempotencyKey: email.id }, // The same email is never sent twice if a retry overlaps.
  );
  if (error) throw new Error(error.message);
  return "sent";
}
