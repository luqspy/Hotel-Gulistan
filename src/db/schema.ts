import { sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, boolean, check, customType, date, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });

// enableRLS() with no rules shuts out everyone but the database owner, which is how this site connects.
// Hosts such as Supabase can also offer tables over the web, and guests' details must never be readable there.

/** What guests choose and pay for, such as "Deluxe". Its page is /rooms/<slug>. */
export const roomTypes = pgTable(
  "room_types",
  {
    id: uuid().primaryKey().defaultRandom(),
    slug: text().notNull().unique(),
    name: text().notNull(),
    description: text().notNull().default(""),
    /** Such as "One double bed". */
    beds: text().notNull().default(""),
    facilities: text().array().notNull().default(sql`'{}'::text[]`),
    pricePaise: integer("price_paise").notNull(),
    adults: integer().notNull(),
    /** Children under 13 allowed on top of the adults. */
    children: integer().notNull().default(0),
    /** Whether one extra bedding, for one more person, can be added. */
    bedding: boolean().notNull().default(false),
    /** A hall, such as the dining hall. It is booked by the day, and nobody sleeps in it. */
    hall: boolean().notNull().default(false),
    active: boolean().notNull().default(true),
    /** Taken away by staff, but kept because old bookings point to it. */
    removed: boolean().notNull().default(false),
    sort: integer().notNull().default(0),
    /** The same type's number at the channel manager. Empty means travel sites don't sell it. */
    channelRoomId: integer("channel_room_id").unique(),
  },
  (t) => [check("room_types_price", sql`${t.pricePaise} > 0`), check("room_types_people", sql`${t.adults} > 0 and ${t.children} >= 0`)],
).enableRLS();

/** One row for each real room in the hotel. Guests never see the number. */
export const rooms = pgTable(
  "rooms",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** The number on the door. */
    number: text().notNull().unique(),
    typeId: uuid("type_id").notNull().references(() => roomTypes.id),
    /** Whether the website may give this room to a guest. */
    active: boolean().notNull().default(true),
    removed: boolean().notNull().default(false),
    sort: integer().notNull().default(0),
  },
  (t) => [index("rooms_type").on(t.typeId)],
).enableRLS();

const bytes = customType<{ data: Buffer; driverData: Uint8Array }>({ dataType: () => "bytea", toDriver: (v) => v, fromDriver: (v) => Buffer.from(v) });

/** Photos of a room type, already made small enough for the web. The first is the main one. */
export const photos = pgTable(
  "photos",
  {
    id: uuid().primaryKey().defaultRandom(),
    typeId: uuid("type_id").notNull().references(() => roomTypes.id, { onDelete: "cascade" }),
    /** What the photo shows, for people who can't see it. */
    alt: text().notNull(),
    data: bytes().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    sort: integer().notNull().default(0),
  },
  (t) => [index("photos_type").on(t.typeId)],
).enableRLS();

/** Figures that are the same for the whole hotel. Always exactly one row. */
export const extras = pgTable(
  "extras",
  {
    id: integer().primaryKey().default(1),
    /** For one room, one night. */
    beddingPaise: integer("bedding_paise").notNull().default(80000),
    /** Tax already inside the prices, in hundredths of a percent. 0 until staff enter it. */
    roomTax: integer("room_tax").notNull().default(0),
    hallTax: integer("hall_tax").notNull().default(0),
  },
  (t) => [check("extras_one", sql`${t.id} = 1`), check("extras_prices", sql`${t.beddingPaise} > 0`), check("extras_tax", sql`${t.roomTax} between 0 and 10000 and ${t.hallTax} between 0 and 10000`)],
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
    /** Set on the coupon a guest gets for their next stay. Only they can use it, and cancelling that booking switches it off. */
    customerId: uuid("customer_id").references(() => customers.id),
    bookingId: uuid("booking_id").unique().references((): AnyPgColumn => bookings.id),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [check("coupons_value", sql`${t.value} > 0 and (${t.kind} <> 'percent' or ${t.value} <= 100)`)],
).enableRLS();

/** One stay and one payment, for one or more rooms: see bookedRooms. */
export const bookings = pgTable(
  "bookings",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Unguessable; the guest's private link is /booking/<token>. */
    token: text().notNull().unique(),
    reference: text().notNull().unique(),
    customerId: uuid("customer_id").references(() => customers.id),
    checkIn: date("check_in").notNull(),
    checkOut: date("check_out").notNull(),
    /** Everyone, in all the rooms. */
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
    /** closure: a room shut for repairs. Kept here so the no_overlap rule covers it; guestName is the reason. import: copied from the hotel's 2026 spreadsheet. channel: made on a travel site. */
    source: text({ enum: ["web", "staff", "closure", "import", "channel"] }).notNull(),
    /** Which travel site, such as "agoda", and its own booking number. */
    channel: text(),
    channelReference: text("channel_reference"),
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

/**
 * The rooms in a booking, with what was chosen and charged for each. The migration `room_types` adds two things
 * Drizzle can't describe. Postgres itself refuses a second held or confirmed booking for the same room on any of the
 * same nights. For that rule the dates and status are copied here, and a trigger keeps them the same as the booking's.
 */
export const bookedRooms = pgTable(
  "booked_rooms",
  {
    id: uuid().primaryKey().defaultRandom(),
    bookingId: uuid("booking_id").notNull().references(() => bookings.id),
    roomId: uuid("room_id").notNull().references(() => rooms.id),
    /** The type the guest booked, even if staff move them to a better room. */
    typeId: uuid("type_id").notNull().references(() => roomTypes.id),
    /** Empty when staff only wrote down the total number of guests. */
    adults: integer(),
    children: integer(),
    bedding: boolean().notNull().default(false),
    /** Prices for one night when it was booked. 0 when staff agreed a price for the whole booking. */
    roomPaise: integer("room_paise").notNull().default(0),
    beddingPaise: integer("bedding_paise").notNull().default(0),
    checkIn: date("check_in").notNull(),
    checkOut: date("check_out").notNull(),
    status: text({ enum: ["held", "confirmed", "expired", "cancelled"] }).notNull(),
  },
  (t) => [index("booked_rooms_booking").on(t.bookingId), check("booked_rooms_prices", sql`${t.roomPaise} >= 0 and ${t.beddingPaise} >= 0`)],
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

/** Money the hotel made outside the bookings here, such as meals, or the daily totals from the 2026 spreadsheet. */
export const sales = pgTable(
  "sales",
  {
    id: uuid().primaryKey().defaultRandom(),
    day: date().notNull(),
    /** hall: the dining hall and food, which has its own tax rate. */
    kind: text({ enum: ["room", "hall"] }).notNull(),
    amountPaise: integer("amount_paise").notNull(),
    note: text().notNull().default(""),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("sales_day").on(t.day), check("sales_amount", sql`${t.amountPaise} > 0`)],
).enableRLS();

/** Bookings on travel sites, as the channel manager last described them. src/lib/channels.ts turns each into a booking here. */
export const channelBookings = pgTable("channel_bookings", {
  /** The channel manager's own number. */
  id: bigint({ mode: "number" }).primaryKey(),
  channel: text().notNull(),
  reference: text().notNull().default(""),
  cancelled: boolean().notNull(),
  channelRoomId: integer("channel_room_id").notNull(),
  rooms: integer().notNull(),
  checkIn: date("check_in").notNull(),
  checkOut: date("check_out").notNull(),
  guests: integer().notNull(),
  guestName: text("guest_name").notNull(),
  phone: text(),
  notes: text(),
  totalPaise: integer("total_paise").notNull(),
  bookingId: uuid("booking_id").unique().references(() => bookings.id),
  /** Whether the booking here says the same as this row. */
  settled: boolean().notNull().default(false),
  /** Why it couldn't be, for staff to sort out. */
  problem: text(),
}).enableRLS();

/** What keeps travel sites from selling a room that is taken here: one entry at the channel manager for each. */
export const channelBlocks = pgTable("channel_blocks", {
  id: bigint({ mode: "number" }).primaryKey(),
  /** The row in booked_rooms it stands for. */
  lineId: uuid("line_id").notNull().unique().references(() => bookedRooms.id),
  channelRoomId: integer("channel_room_id").notNull(),
  checkIn: date("check_in").notNull(),
  checkOut: date("check_out").notNull(),
}).enableRLS();

/** How the last exchange with the channel manager went. Always exactly one row. */
export const channelSync = pgTable("channel_sync", {
  id: integer().primaryKey().default(1),
  startedAt: at("started_at"),
  /** Until then nobody else may start one. */
  busyUntil: at("busy_until"),
  /** The start of the last one that worked. */
  workedAt: at("worked_at"),
  error: text(),
}, (t) => [check("channel_sync_one", sql`${t.id} = 1`)]).enableRLS();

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

export type RoomType = typeof roomTypes.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type Extras = typeof extras.$inferSelect;
export type Coupon = typeof coupons.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type ChannelBooking = typeof channelBookings.$inferSelect;
export type BookedRoom = typeof bookedRooms.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Staff = typeof staff.$inferSelect;
