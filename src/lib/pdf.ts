import PDFDocument from "pdfkit";
import type { Payment } from "@/db/schema";
import type { BookingDetails } from "./bookings";
import { formatDate, nightsBetween } from "./dates";
import { plural } from "./format";
import { brand, hotel } from "./hotel";
import { refundOf } from "./refunds";
import { methods, paymentStatus } from "./status";

// PDFKit's built-in Helvetica covers Western European letters only and has no ₹, hence INR.
const money = (paise: number) =>
  `INR ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2 }).format(paise / 100)}`;
const printable = (text: string) => /^[\x20-\x7e\xa0-\xff]*$/.test(text);
const moment = (at: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: hotel.timeZone }).format(at);

const LEFT = 56;
const RIGHT = 539; // A4 is 595 points wide
type Row = [label: string, value: string, bold?: boolean];

/** A one-page document with the hotel's heading, a title and a list of sections. */
function page(title: string, info: Row[], sections: { heading: string; rows: Row[] }[], notes: string[]) {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margins: { top: 48, bottom: 40, left: LEFT, right: 56 }, lang: "en-IN", displayTitle: true, info: { Title: `${title}, ${hotel.name}`, Author: hotel.name } });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.rect(0, 0, 595.28, 104).fill(brand.ink);
    doc.fill(brand.accent).font("Helvetica-Bold").fontSize(22).text(hotel.name, LEFT, 38);
    doc.fill("#ffffff").font("Helvetica").fontSize(9)
      .text([hotel.street, hotel.area, hotel.region, hotel.phones.map((p) => p.label).join(" / ")].join("\n"), 330, 30, { width: RIGHT - 330, align: "right", lineGap: 2.5 });

    doc.fill(brand.ink).font("Helvetica-Bold").fontSize(20).text(title, LEFT, 136);
    let y = doc.y + 12;

    const row = ([label, value, bold]: Row) => {
      doc.fontSize(10.5).fill(brand.muted).font("Helvetica").text(label, LEFT, y, { width: 190 });
      const below = doc.y;
      doc.fill(brand.ink).font(bold ? "Helvetica-Bold" : "Helvetica").text(value, LEFT + 200, y, { width: RIGHT - LEFT - 200, align: "right" });
      y = Math.max(below, doc.y) + 6;
      doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.6).stroke(brand.line);
      y += 7;
    };

    info.forEach(row);
    for (const { heading, rows } of sections) {
      y += 14;
      doc.fill(brand.ink).font("Helvetica-Bold").fontSize(13).text(heading, LEFT, y);
      y = doc.y + 8;
      rows.forEach(row);
    }
    y += 14;
    doc.fill(brand.muted).font("Helvetica").fontSize(9.5).text(notes.join("\n"), LEFT, y, { width: RIGHT - LEFT, lineGap: 3 });
    doc.end();
  });
}

function guest({ booking: b }: BookingDetails): Row[] {
  // A name in Devanagari or Urdu can't be printed in this font, so the email stands in for it.
  const name: Row[] = printable(b.guestName) ? [["Guest", b.guestName]] : [];
  return [...name, ...(b.email ? [["Email", b.email] as Row] : []), ...(b.phone ? [["Phone", b.phone] as Row] : [])];
}

const roomName = ({ room }: BookingDetails) => (printable(room.name) ? `${room.number}, ${room.name}` : room.number);

/** Only for a confirmed booking, so the PDF can't exist without a verified payment behind it. */
export async function confirmationPdf(d: BookingDetails) {
  const { booking: b, paidPaise, balancePaise } = d;
  if (b.status !== "confirmed") throw new Error("Only a confirmed booking has a confirmation");
  const nights = nightsBetween(b.checkIn, b.checkOut);
  return page(
    balancePaise > 0 ? "Reservation confirmation" : "Booking confirmation",
    [["Booking reference", b.reference, true], ["Confirmed", `${moment(b.confirmedAt!)} IST`], ...guest(d)],
    [
      {
        heading: "Your stay",
        rows: [["Room", roomName(d), true], ["Check-in", formatDate(b.checkIn)], ["Check-out", formatDate(b.checkOut)], ["Nights", String(nights)], ["Guests", String(b.guests)]],
      },
      {
        heading: "Price",
        rows: [
          [`${plural(nights, "night")} at ${money(Math.round(b.subtotalPaise / nights))}`, money(b.subtotalPaise)],
          ...(b.discountPaise ? [[`Coupon ${b.couponCode}`, `- ${money(b.discountPaise)}`] as Row] : []),
          ["Total, taxes included", money(b.totalPaise), true],
          ["Paid", money(paidPaise)],
          ["Still to pay", money(balancePaise), balancePaise > 0],
          ["Payment status", paymentStatus(d), true],
        ],
      },
    ],
    [`Please arrive before ${hotel.latestArrival} and check out by ${hotel.checkOutBy}. To change or cancel, call reception and quote ${b.reference}.`],
  );
}

/** Payments that really reached us, oldest first. Their order gives each receipt its number. */
export const receivedPayments = (list: Payment[]) =>
  list.filter((p) => p.paidAt).sort((a, b) => a.paidAt!.getTime() - b.paidAt!.getTime());

const reference = (p: Payment) => p.paymentId ?? (p.note && printable(p.note) ? p.note : "");
const purposes = { full: "Full payment", advance: "Advance payment", balance: "Balance payment" };

export async function receiptPdf(d: BookingDetails, payment: Payment) {
  const { booking: b } = d;
  const received = receivedPayments(d.payments);
  const index = received.findIndex((p) => p.id === payment.id);
  if (index < 0) throw new Error("Only a verified payment has a receipt");
  const soFar = received.slice(0, index + 1).reduce((n, p) => n + p.amountPaise, 0);
  const kept = payment.status === "paid";
  const part = refundOf(payment) < payment.amountPaise;
  const status = kept ? "Received" : payment.status === "refunded" ? (part ? "Part refunded" : "Refunded") : "Refund being processed";
  return page(
    "Payment receipt",
    [["Receipt number", `${b.reference}-${index + 1}`, true], ["Date", `${moment(payment.paidAt!)} IST`], ...guest(d)],
    [
      {
        heading: "Payment",
        rows: [
          ["For", purposes[payment.kind]], ["Amount", money(payment.amountPaise), true], ["Paid through", payment.method === "razorpay" ? "Razorpay" : `${methods[payment.method]} at reception`],
          ...(reference(payment) ? [["Transaction reference", reference(payment)] as Row] : []), ["Status", status, true],
          ...(!kept && part ? [[payment.status === "refunded" ? "Amount refunded" : "Amount to refund", money(refundOf(payment))] as Row] : []),
          ...(payment.status === "refunded" ? [["Refunded on", `${moment(payment.refundedAt!)} IST`] as Row, ...(payment.refundId ? [["Refund reference", payment.refundId] as Row] : [])] : []),
        ],
      },
      {
        heading: "Booking",
        rows: [
          ["Booking reference", b.reference], ["Room", roomName(d)], ["Stay", `${formatDate(b.checkIn)} to ${formatDate(b.checkOut)}`],
          ["Booking total, taxes included", money(b.totalPaise)],
          ...(kept ? [["Left to pay after this payment", money(Math.max(0, b.totalPaise - soFar))] as Row] : []),
        ],
      },
    ],
    ["This is a receipt for payment, not a tax invoice."],
  );
}
