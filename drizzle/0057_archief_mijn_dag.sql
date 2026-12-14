ALTER TABLE "app_homebase"."pages" ADD COLUMN "archived_from" text;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "day_plan" jsonb;