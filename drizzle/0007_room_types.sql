-- Rooms are sold by type, and one booking can hold several rooms. Existing rooms and bookings are carried over.
CREATE TABLE "room_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"beds" text DEFAULT '' NOT NULL,
	"facilities" text[] DEFAULT '{}'::text[] NOT NULL,
	"price_paise" integer NOT NULL,
	"adults" integer NOT NULL,
	"children" integer DEFAULT 0 NOT NULL,
	"bedding" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"removed" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "room_types_slug_unique" UNIQUE("slug"),
	CONSTRAINT "room_types_price" CHECK ("room_types"."price_paise" > 0),
	CONSTRAINT "room_types_people" CHECK ("room_types"."adults" > 0 and "room_types"."children" >= 0)
);
--> statement-breakpoint
ALTER TABLE "room_types" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type_id" uuid NOT NULL CONSTRAINT "photos_type_id_room_types_id_fk" REFERENCES "room_types"("id") ON DELETE cascade,
	"alt" text NOT NULL,
	"data" bytea NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "photos" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE INDEX "photos_type" ON "photos" USING btree ("type_id");
--> statement-breakpoint
CREATE TABLE "extras" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"dining_paise" integer DEFAULT 120000 NOT NULL,
	"bedding_paise" integer DEFAULT 80000 NOT NULL,
	CONSTRAINT "extras_one" CHECK ("extras"."id" = 1),
	CONSTRAINT "extras_prices" CHECK ("extras"."dining_paise" > 0 and "extras"."bedding_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "extras" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO "extras" DEFAULT VALUES;
--> statement-breakpoint
-- One type for each room name there was. "old-" keeps these clear of the new types' addresses.
INSERT INTO "room_types" ("slug", "name", "description", "facilities", "price_paise", "adults", "active", "sort")
SELECT 'old-' || trim(both '-' from regexp_replace(lower("name"), '[^a-z0-9]+', '-', 'g')), "name", "description", "facilities", "price_paise", "max_guests", "any_active", "sort"
FROM (SELECT DISTINCT ON ("name") *, bool_or("active") OVER (PARTITION BY "name") AS "any_active" FROM "rooms" ORDER BY "name", "sort") AS "first";
--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "type_id" uuid CONSTRAINT "rooms_type_id_room_types_id_fk" REFERENCES "room_types"("id");
--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "removed" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "rooms" SET "type_id" = "room_types"."id" FROM "room_types" WHERE "room_types"."name" = "rooms"."name";
--> statement-breakpoint
ALTER TABLE "rooms" ALTER COLUMN "type_id" SET NOT NULL;
--> statement-breakpoint
CREATE INDEX "rooms_type" ON "rooms" USING btree ("type_id");
--> statement-breakpoint
CREATE TABLE "booked_rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL CONSTRAINT "booked_rooms_booking_id_bookings_id_fk" REFERENCES "bookings"("id"),
	"room_id" uuid NOT NULL CONSTRAINT "booked_rooms_room_id_rooms_id_fk" REFERENCES "rooms"("id"),
	"type_id" uuid NOT NULL CONSTRAINT "booked_rooms_type_id_room_types_id_fk" REFERENCES "room_types"("id"),
	"adults" integer,
	"children" integer,
	"dining" boolean DEFAULT false NOT NULL,
	"bedding" boolean DEFAULT false NOT NULL,
	"room_paise" integer DEFAULT 0 NOT NULL,
	"dining_paise" integer DEFAULT 0 NOT NULL,
	"bedding_paise" integer DEFAULT 0 NOT NULL,
	"check_in" date NOT NULL,
	"check_out" date NOT NULL,
	"status" text NOT NULL,
	CONSTRAINT "booked_rooms_prices" CHECK ("booked_rooms"."room_paise" >= 0 and "booked_rooms"."dining_paise" >= 0 and "booked_rooms"."bedding_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "booked_rooms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE INDEX "booked_rooms_booking" ON "booked_rooms" USING btree ("booking_id");
--> statement-breakpoint
INSERT INTO "booked_rooms" ("booking_id", "room_id", "type_id", "room_paise", "check_in", "check_out", "status")
SELECT b."id", b."room_id", r."type_id", b."subtotal_paise" / (b."check_out" - b."check_in"), b."check_in", b."check_out", b."status"
FROM "bookings" b JOIN "rooms" r ON r."id" = b."room_id";
--> statement-breakpoint
-- The same room can't be held or confirmed twice for any of the same nights.
-- '[)' leaves out the check-out day, so the next guest can arrive on it.
ALTER TABLE "booked_rooms" ADD CONSTRAINT "booked_rooms_no_overlap"
  EXCLUDE USING gist ("room_id" WITH =, daterange("check_in", "check_out", '[)') WITH &&)
  WHERE ("status" IN ('held', 'confirmed'));
--> statement-breakpoint
CREATE FUNCTION "copy_booking_to_rooms"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.booked_rooms SET check_in = NEW.check_in, check_out = NEW.check_out, status = NEW.status WHERE booking_id = NEW.id;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER "booking_changed" AFTER UPDATE OF "check_in", "check_out", "status" ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "copy_booking_to_rooms"();
--> statement-breakpoint
CREATE FUNCTION "copy_booking_to_new_room"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  SELECT b.check_in, b.check_out, b.status INTO STRICT NEW.check_in, NEW.check_out, NEW.status FROM public.bookings b WHERE b.id = NEW.booking_id;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER "room_booked" BEFORE INSERT ON "booked_rooms"
  FOR EACH ROW EXECUTE FUNCTION "copy_booking_to_new_room"();
--> statement-breakpoint
ALTER TABLE "bookings" DROP COLUMN "room_id";
--> statement-breakpoint
ALTER TABLE "rooms" DROP COLUMN "name", DROP COLUMN "description", DROP COLUMN "facilities", DROP COLUMN "price_paise", DROP COLUMN "max_guests", DROP COLUMN "photo_set";
--> statement-breakpoint
ALTER TABLE "coupons" ADD COLUMN "customer_id" uuid CONSTRAINT "coupons_customer_id_customers_id_fk" REFERENCES "customers"("id");
--> statement-breakpoint
ALTER TABLE "coupons" ADD COLUMN "booking_id" uuid CONSTRAINT "coupons_booking_id_unique" UNIQUE CONSTRAINT "coupons_booking_id_bookings_id_fk" REFERENCES "bookings"("id");
