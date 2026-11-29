CREATE TABLE "app_homebase"."sso_tickets" (
	"jti" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "marketing_id" text;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD CONSTRAINT "users_marketing_id_unique" UNIQUE("marketing_id");