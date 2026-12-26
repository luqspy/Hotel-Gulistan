-- The dining hall is booked like a room instead of being ticked for each room. No booking had dining with a price.
ALTER TABLE "room_types" ADD COLUMN "hall" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "booked_rooms" DROP CONSTRAINT "booked_rooms_prices", DROP COLUMN "dining", DROP COLUMN "dining_paise",
  ADD CONSTRAINT "booked_rooms_prices" CHECK ("booked_rooms"."room_paise" >= 0 and "booked_rooms"."bedding_paise" >= 0);
--> statement-breakpoint
ALTER TABLE "extras" DROP CONSTRAINT "extras_prices", DROP COLUMN "dining_paise",
  ADD COLUMN "room_tax" integer DEFAULT 0 NOT NULL, ADD COLUMN "hall_tax" integer DEFAULT 0 NOT NULL,
  ADD CONSTRAINT "extras_prices" CHECK ("extras"."bedding_paise" > 0),
  ADD CONSTRAINT "extras_tax" CHECK ("extras"."room_tax" between 0 and 10000 and "extras"."hall_tax" between 0 and 10000);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_amount" CHECK ("sales"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "sales" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE INDEX "sales_day" ON "sales" USING btree ("day");
--> statement-breakpoint
-- A hall is booked for one day of the stay, so a line may bring its own dates. Lines without any still get the booking's.
CREATE OR REPLACE FUNCTION "copy_booking_to_new_room"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  SELECT coalesce(NEW.check_in, b.check_in), coalesce(NEW.check_out, b.check_out), b.status INTO STRICT NEW.check_in, NEW.check_out, NEW.status
    FROM public.bookings b WHERE b.id = NEW.booking_id;
  IF EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = NEW.booking_id AND (NEW.check_in < b.check_in OR NEW.check_out > b.check_out)) THEN
    RAISE EXCEPTION 'a booked room is outside its booking''s dates';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "copy_booking_to_rooms"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.booked_rooms SET status = NEW.status,
    check_in = CASE WHEN check_in = OLD.check_in AND check_out = OLD.check_out THEN NEW.check_in ELSE check_in END,
    check_out = CASE WHEN check_in = OLD.check_in AND check_out = OLD.check_out THEN NEW.check_out ELSE check_out END
    WHERE booking_id = NEW.id;
  RETURN NULL;
END $$;
