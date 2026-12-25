import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });

// enableRLS() with no rules shuts out everyone but the database owner, which is how this site connects.
// Hosts such as Supabase can also offer tables over the web, and guests' details must never be readable there.

/** One row for each real room in the hotel. */
export const rooms = pgTable(
  "rooms",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** The number on the door. Also the room's web address, /rooms/<number>. */
    number: text().notNull().unique(),
    name: text().notNull(),
    description: text().notNull().default(""),
    facilities: text().array().notNull().default(sql`'{}'::text[]`),
    pricePaise: integer("price_paise").notNull(),
    maxGuests: integer("max_guests").notNull(),
    /** A key of photoSets in src/lib/rooms.ts. */
    photoSet: text("photo_set"),
    active: boolean().notNull().default(true),
    sort: integer().notNull().default(0),
  },
  (t) => [check("rooms_price", sql`${t.pricePaise} > 0`), check("rooms_guests", sql`${t.maxGuests} > 0`)],
).enableRLS();

export const customers = pgTable("customers", {
  id: uuid().primaryKey().defaultRandom(),
  /** Always lower case. */
  email: text().notNull().unique(),
  createdAt: at("created_at").notNull().defaultNow(),
}).enableRLS();

export const coupons = pgTable(
  "coupons",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Always upper case. */
    code: text().notNull().unique(),
    kind: text({ enum: ["percent", "fixed"] }).notNull(),
    /** Whole percent, or paise for a fixed amount. */
    value: integer().notNull(),
    minPaise: integer("min_paise").notNull().default(0),
    maxDiscountPaise: integer("max_discount_paise"),
    /** The last day it works, by the date in Srinagar. */
    expiresOn: date("expires_on"),
    usageLimit: integer("usage_limit"),
    perCustomerLimit: integer("per_customer_limit"),
    active: boolean().notNull().default(true),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [check("coupons_value", sql`${t.value} > 0 and (${t.kind} <> 'percent' or ${t.value} <= 100)`)],
).enableRLS();

/**
 * The migration `no_overlap` adds a rule Drizzle can't describe: Postgres itself refuses a
 * second held or confirmed booking for the same room on any of the same nights.
 */
export const bookings = pgTable(
  "bookings",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Unguessable; the guest's private link is /booking/<token>. */
    token: text().notNull().unique(),
    reference: text().notNull().unique(),
    roomId: uuid("room_id").notNull().references(() => rooms.id),
    customerId: uuid("customer_id").references(() => customers.id),
    checkIn: date("check_in").notNull(),
    checkOut: date("check_out").notNull(),
    guests: integer().notNull(),
    guestName: text("guest_name").notNull(),
    email: text(),
    phone: text(),
    notes: text(),
    /** full: Book Now. advance: Reserve Now, with the rest paid later. */
    plan: text({ enum: ["full", "advance"] }).notNull(),
    subtotalPaise: integer("subtotal_paise").notNull(),
    couponId: uuid("coupon_id").references(() => coupons.id),
    couponCode: text("coupon_code"),
    discountPaise: integer("discount_paise").notNull().default(0),
    /** After the discount. */
    totalPaise: integer("total_paise").notNull(),
    status: text({ enum: ["held", "confirmed", "expired", "cancelled"] }).notNull(),
    /** closure: a room shut for repairs. Kept here so the no_overlap rule covers it; guestName is the reason. */
    source: text({ enum: ["web", "staff", "closure"] }).notNull(),
    holdExpiresAt: at("hold_expires_at"),
    createdAt: at("created_at").notNull().defaultNow(),
    confirmedAt: at("confirmed_at"),
    cancelledAt: at("cancelled_at"),
  },
  (t) => [
    index("bookings_coupon").on(t.couponId),
    check("bookings_dates", sql`${t.checkOut} > ${t.checkIn}`),
    check("bookings_total", sql`${t.discountPaise} >= 0 and ${t.totalPaise} >= 0 and ${t.totalPaise} = ${t.subtotalPaise} - ${t.discountPaise}`),
  ],
).enableRLS();

/** Every payment order we open, whether or not it is ever paid. */
export const payments = pgTable(
  "payments",
  {
    id: uuid().primaryKey().defaultRandom(),
    bookingId: uuid("booking_id").notNull().references(() => bookings.id),
    kind: text({ enum: ["full", "advance", "balance"] }).notNull(),
    amountPaise: integer("amount_paise").notNull(),
    /** razorpay, or how the money was taken at the desk. */
    method: text({ enum: ["razorpay", "cash", "upi", "card", "bank"] }).notNull().default("razorpay"),
    /** Razorpay's order. Empty for money taken at the desk. */
    orderId: text("order_id").unique(),
    paymentId: text("payment_id").unique(),
    /** What staff wrote down, such as a UPI reference. */
    note: text(),
    /** void: a desk payment entered by mistake. refund_due: money we have but owe back, e.g. it arrived after the room was sold. */
    status: text({ enum: ["created", "paid", "refund_due", "refund_pending", "refund_failed", "refunded", "void"] }).notNull().default("created"),
    /** Why the last attempt failed, in Razorpay's words. */
    failure: text(),
    /** Set when a cancelled booking gets part of a payment back. Empty means all of it. */
    refundPaise: integer("refund_paise"),
    /** Razorpay's last refund for this payment, including one that failed. */
    refundId: text("refund_id"),
    createdAt: at("created_at").notNull().defaultNow(),
    paidAt: at("paid_at"),
    refundedAt: at("refunded_at"),
  },
  (t) => [index("payments_booking").on(t.bookingId), check("payments_amount", sql`${t.amountPaise} >= 100`), check("payments_refund", sql`${t.refundPaise} between 100 and ${t.amountPaise}`), check("payments_order", sql`${t.method} <> 'razorpay' or ${t.orderId} is not null`)],
).enableRLS();

/** One row for each address and browser asking to sign in. Asking again replaces the code. */
export const loginCodes = pgTable("login_codes", {
  /** A hash of the address and the browser's cookie. The column kept its first name. */
  key: text("email").primaryKey(),
  codeHash: text("code_hash").notNull(),
  attempts: integer().notNull().default(0),
  expiresAt: at("expires_at").notNull(),
}).enableRLS();

/** Signed-in guests. With a bookingId, the session opens that one booking only. */
export const customerSessions = pgTable("customer_sessions", {
  /** A hash, so a copy of this table can't be used to sign in. */
  tokenHash: text("token_hash").primaryKey(),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  bookingId: uuid("booking_id").references(() => bookings.id),
  expiresAt: at("expires_at").notNull(),
}).enableRLS();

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
).enableRLS();

/** People who can sign in at /staff. What each role may do is in src/lib/staff.ts. */
export const staff = pgTable("staff", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  /** Always lower case. */
  email: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text({ enum: ["reception", "manager", "owner"] }).notNull(),
  active: boolean().notNull().default(true),
  createdAt: at("created_at").notNull().defaultNow(),
}).enableRLS();

export const staffSessions = pgTable("staff_sessions", {
  /** A hash, so a copy of this table can't be used to sign in. */
  tokenHash: text("token_hash").primaryKey(),
  staffId: uuid("staff_id").notNull().references(() => staff.id),
  expiresAt: at("expires_at").notNull(),
}).enableRLS();

/** Who changed what. The site only ever adds to this. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    at: at("at").notNull().defaultNow(),
    staffId: uuid("staff_id").references(() => staff.id),
    /** Kept as text, so the record still reads properly if the person is renamed. */
    staffName: text("staff_name").notNull(),
    action: text().notNull(),
    detail: text().notNull().default(""),
    bookingId: uuid("booking_id").references(() => bookings.id),
  },
  (t) => [index("audit_log_at").on(t.at), index("audit_log_booking").on(t.bookingId)],
).enableRLS();

export const rateLimits = pgTable("rate_limits", {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetsAt: at("resets_at").notNull(),
}).enableRLS();

export type Room = typeof rooms.$inferSelect;
export type Coupon = typeof coupons.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Staff = typeof staff.$inferSelect;
