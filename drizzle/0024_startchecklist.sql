CREATE TABLE "app_homebase"."app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "onboarding_page_id" uuid;--> statement-breakpoint
ALTER TABLE "app_homebase"."app_settings" ADD CONSTRAINT "app_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;