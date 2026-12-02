CREATE TABLE "simulation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"raffle_id" uuid NOT NULL,
	"created_by" text NOT NULL,
	"status" "raffle_status" DEFAULT 'open' NOT NULL,
	"rules" jsonb NOT NULL,
	"rounds_before" integer NOT NULL,
	"pulled_before" integer NOT NULL,
	"planned_draws" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "simulation_entry" (
	"simulation_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"label" text NOT NULL,
	"ticket" text NOT NULL,
	"count" integer NOT NULL,
	"picked_before" integer NOT NULL,
	CONSTRAINT "simulation_entry_simulation_id_position_pk" PRIMARY KEY("simulation_id","position")
);
--> statement-breakpoint
CREATE TABLE "simulation_round" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"simulation_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"raffle_key" text NOT NULL,
	"pick_count" integer NOT NULL,
	"slots" jsonb NOT NULL,
	"entrants_root" text,
	"request_tx" text,
	"request_id" text,
	"requested_at" timestamp with time zone,
	"random_word" text,
	"pulled" jsonb,
	"drawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "simulation" ADD CONSTRAINT "simulation_raffle_id_raffle_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "public"."raffle"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "simulation" ADD CONSTRAINT "simulation_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "simulation_entry" ADD CONSTRAINT "simulation_entry_simulation_id_simulation_id_fk" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "simulation_round" ADD CONSTRAINT "simulation_round_simulation_id_simulation_id_fk" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "simulation_raffle_idx" ON "simulation" USING btree ("raffle_id");--> statement-breakpoint
CREATE UNIQUE INDEX "simulation_round_uniq" ON "simulation_round" USING btree ("simulation_id","round");