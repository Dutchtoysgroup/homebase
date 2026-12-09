-- Overstap naar inloggen met Microsoft (1.49.0): testgebruikers voor "Bekijk als", en onthouden via welke route de
-- browser was ingelogd als de desktop-app een code inwisselt. Idempotent, zodat een tweede run niets doet.
ALTER TABLE "app_homebase"."desktop_login_codes" ADD COLUMN IF NOT EXISTS "login_via" text;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN IF NOT EXISTS "is_test" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN IF NOT EXISTS "viewing_as_id" uuid;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_viewing_as_id_users_id_fk') THEN
    ALTER TABLE "app_homebase"."users" ADD CONSTRAINT "users_viewing_as_id_users_id_fk" FOREIGN KEY ("viewing_as_id") REFERENCES "app_homebase"."users"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;
