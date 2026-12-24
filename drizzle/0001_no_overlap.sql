-- The same room can't be held or confirmed twice for any of the same nights.
-- '[)' leaves out the check-out day, so the next guest can arrive on it.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap"
  EXCLUDE USING gist ("room_id" WITH =, daterange("check_in", "check_out", '[)') WITH &&)
  WHERE ("status" IN ('held', 'confirmed'));
