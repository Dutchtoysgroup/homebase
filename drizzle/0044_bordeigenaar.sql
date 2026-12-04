ALTER TABLE "app_homebase"."pages" ADD COLUMN "owner_id" uuid;--> statement-breakpoint
ALTER TABLE "app_homebase"."pages" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_homebase"."pages" ADD COLUMN "archived_by" uuid;--> statement-breakpoint
ALTER TABLE "app_homebase"."pages" ADD COLUMN "stale_notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_homebase"."pages" ADD CONSTRAINT "pages_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."pages" ADD CONSTRAINT "pages_archived_by_users_id_fk" FOREIGN KEY ("archived_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;