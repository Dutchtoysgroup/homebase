ALTER TABLE "app_homebase"."page_follows" ADD COLUMN "level" text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "notification_push" jsonb;