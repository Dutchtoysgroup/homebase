CREATE TABLE "app_homebase"."item_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"actor_id" uuid,
	"kind" text NOT NULL,
	"property" text,
	"before" jsonb,
	"after" jsonb,
	"via" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "item_activity_row_idx" ON "app_homebase"."item_activity" USING btree ("row_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "item_activity_db_idx" ON "app_homebase"."item_activity" USING btree ("database_id","at" DESC NULLS LAST);