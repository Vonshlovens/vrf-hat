ALTER TABLE "user" ADD COLUMN "approved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Everyone who signed up before approval existed is already in.
UPDATE "user" SET "approved" = true;
