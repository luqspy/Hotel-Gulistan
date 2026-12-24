import { getDb } from "@/db";
import { openBooking } from "@/lib/access";
import { confirmationPdf, receiptPdf, receivedPayments } from "@/lib/pdf";

const missing = () => new Response("Not found", { status: 404 });

/** confirmation.pdf, or receipt-1.pdf, receipt-2.pdf... Only for the guest whose booking it is. */
export async function GET(_: Request, { params }: RouteContext<"/booking/[token]/[document]">) {
  const { token, document } = await params;
  const found = await openBooking(await getDb(), token);
  if (!found) return missing();
  let pdf: Buffer;
  if (document === "confirmation.pdf") {
    if (found.booking.status !== "confirmed") return missing();
    pdf = await confirmationPdf(found);
  } else {
    const number = Number(/^receipt-(\d{1,2})\.pdf$/.exec(document)?.[1]);
    const payment = receivedPayments(found.payments)[number - 1];
    if (!payment) return missing();
    pdf = await receiptPdf(found, payment);
  }
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${found.booking.reference}-${document}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
