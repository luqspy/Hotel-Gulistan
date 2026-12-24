import { boolean, date, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });

export const roomTypes = pgTable("room_types", {
  id: text().primaryKey(),
  name: text().notNull(),
  pricePaise: integer("price_paise").notNull(),
  /** How many rooms of this type can be sold online each night. */
  inventory: integer().notNull(),
  maxGuests: integer("max_guests").notNull(),
  active: boolean().notNull().default(true),
  sort: integer().notNull().default(0),
});

export const bookings = pgTable(
  "bookings",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Unguessable; the guest's private link is /booking/<token>. */
    token: text().notNull().unique(),
    reference: text().notNull().unique(),
    roomTypeId: text("room_type_id").notNull().references(() => roomTypes.id),
    checkIn: date("check_in").notNull(),
    checkOut: date("check_out").notNull(),
    rooms: integer().notNull(),
    guests: integer().notNull(),
    guestName: text("guest_name").notNull(),
    email: text(),
    phone: text(),
    notes: text(),
    totalPaise: integer("total_paise").notNull(),
    /** needs_refund: payment arrived after the hold ran out and the room had been sold. */
    status: text({ enum: ["held", "confirmed", "cancelled", "needs_refund"] }).notNull(),
    source: text({ enum: ["web", "staff"] }).notNull(),
    holdExpiresAt: at("hold_expires_at"),
    paymentProvider: text("payment_provider", { enum: ["razorpay", "demo"] }),
    orderId: text("order_id").unique(),
    paymentId: text("payment_id").unique(),
    refundStatus: text("refund_status", { enum: ["pending", "done", "failed"] }),
    refundId: text("refund_id"),
    createdAt: at("created_at").notNull().defaultNow(),
    confirmedAt: at("confirmed_at"),
    cancelledAt: at("cancelled_at"),
  },
  (t) => [index("bookings_room_dates").on(t.roomTypeId, t.checkIn, t.checkOut)],
);

/** Emails are saved in the same transaction as the booking change, then sent. */
export const emails = pgTable(
  "emails",
  {
    id: uuid().primaryKey().defaultRandom(),
    bookingId: uuid("booking_id").notNull().references(() => bookings.id),
    kind: text().notNull(),
    recipient: text().notNull(),
    subject: text().notNull(),
    html: text().notNull(),
    text: text().notNull(),
    status: text({ enum: ["pending", "sent", "saved", "failed"] }).notNull().default("pending"),
    error: text(),
    createdAt: at("created_at").notNull().defaultNow(),
    sentAt: at("sent_at"),
  },
  (t) => [unique("emails_once").on(t.bookingId, t.kind)],
);

export const rateLimits = pgTable("rate_limits", {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetsAt: at("resets_at").notNull(),
});

export type RoomType = typeof roomTypes.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
