ALTER TABLE "app_homebase"."feedback" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_homebase"."feedback" ADD COLUMN "resolved_mail" text;--> statement-breakpoint
ALTER TABLE "app_homebase"."feedback" ADD COLUMN "resolved_mail_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."feedback" ADD COLUMN "resolved_mail_error" text;