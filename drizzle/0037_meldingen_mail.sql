ALTER TABLE "app_homebase"."notifications" ADD COLUMN "mailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "notification_mail" jsonb;--> statement-breakpoint
CREATE INDEX "notifications_mail_idx" ON "app_homebase"."notifications" USING btree ("created_at") WHERE "app_homebase"."notifications"."mailed_at" IS NULL AND "app_homebase"."notifications"."read_at" IS NULL;--> statement-breakpoint
-- Bestaande meldingen gaan niet alsnog per mail: we beginnen vanaf nu.
UPDATE "app_homebase"."notifications" SET "mailed_at" = now() WHERE "mailed_at" IS NULL;