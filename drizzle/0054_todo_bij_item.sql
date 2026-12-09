-- To-do's bij een item (1.50): een eigen to-do kan horen bij een item op een bord. De koppeling staat op de to-do (in je
-- privé-database), zodat het bord niets extra's hoeft te laden. Idempotent, zodat een tweede run niets doet.
ALTER TABLE "app_homebase"."pages" ADD COLUMN IF NOT EXISTS "for_item_id" uuid;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pages_for_item_id_pages_id_fk') THEN
    ALTER TABLE "app_homebase"."pages" ADD CONSTRAINT "pages_for_item_id_pages_id_fk" FOREIGN KEY ("for_item_id") REFERENCES "app_homebase"."pages"("id") ON DELETE set null ON UPDATE no action NOT VALID;
    ALTER TABLE "app_homebase"."pages" VALIDATE CONSTRAINT "pages_for_item_id_pages_id_fk";
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pages_for_item_idx" ON "app_homebase"."pages" USING btree ("for_item_id") WHERE "app_homebase"."pages"."for_item_id" IS NOT NULL;
