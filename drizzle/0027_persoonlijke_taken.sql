ALTER TABLE "app_homebase"."users" ADD COLUMN "calendar_page_id" uuid;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "show_assigned" boolean DEFAULT true NOT NULL;