CREATE TABLE "channel_blocks" (
	"id" bigint PRIMARY KEY NOT NULL,
	"line_id" uuid NOT NULL,
	"channel_room_id" integer NOT NULL,
	"check_in" date NOT NULL,
	"check_out" date NOT NULL,
	CONSTRAINT "channel_blocks_line_id_unique" UNIQUE("line_id")
);
--> statement-breakpoint
ALTER TABLE "channel_blocks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "channel_bookings" (
	"id" bigint PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"cancelled" boolean NOT NULL,
	"channel_room_id" integer NOT NULL,
	"rooms" integer NOT NULL,
	"check_in" date NOT NULL,
	"check_out" date NOT NULL,
	"guests" integer NOT NULL,
	"guest_name" text NOT NULL,
	"phone" text,
	"notes" text,
	"total_paise" integer NOT NULL,
	"booking_id" uuid,
	"settled" boolean DEFAULT false NOT NULL,
	"problem" text,
	CONSTRAINT "channel_bookings_booking_id_unique" UNIQUE("booking_id")
);
--> statement-breakpoint
ALTER TABLE "channel_bookings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "channel_sync" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone,
	"busy_until" timestamp with time zone,
	"worked_at" timestamp with time zone,
	"error" text,
	CONSTRAINT "channel_sync_one" CHECK ("channel_sync"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "channel_sync" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "channel" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "channel_reference" text;--> statement-breakpoint
ALTER TABLE "room_types" ADD COLUMN "channel_room_id" integer;--> statement-breakpoint
ALTER TABLE "channel_blocks" ADD CONSTRAINT "channel_blocks_line_id_booked_rooms_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."booked_rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_bookings" ADD CONSTRAINT "channel_bookings_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_types" ADD CONSTRAINT "room_types_channel_room_id_unique" UNIQUE("channel_room_id");