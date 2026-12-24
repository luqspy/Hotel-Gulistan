import { formatDate } from "./dates";
import { plural } from "./format";
import { hotel } from "./hotel";
import type { Stay } from "./stay-params";

/** Opens WhatsApp with the request written out. Reception agrees it, then adds the booking at /staff/new. */
export function beddingRequest(room: { number: string; name: string }, stay?: Stay) {
  const dates = stay ? ` from ${formatDate(stay.checkIn)} to ${formatDate(stay.checkOut)} for ${plural(stay.guests, "guest")}` : "";
  return `${hotel.whatsapp}?text=${encodeURIComponent(`Hello, I'd like to book room ${room.number} (${room.name})${dates}. Can you provide extra bedding?`)}`;
}
