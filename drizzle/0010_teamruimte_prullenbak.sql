ALTER TABLE "app_homebase"."spaces" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_homebase"."spaces" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "app_homebase"."spaces" ADD CONSTRAINT "spaces_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;