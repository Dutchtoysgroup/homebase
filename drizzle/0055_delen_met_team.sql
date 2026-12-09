-- Delen met een team (V2): een pagina, bord of notitie delen met alle leden van een team (gedeelde ruimte). Wie lid wordt,
-- krijgt toegang; wie vertrekt, verliest die. Idempotent, zodat een tweede run niets doet.
CREATE TABLE IF NOT EXISTS "app_homebase"."page_team_grants" (
	"page_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"level" "app_homebase"."access_level" NOT NULL,
	"granted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_team_grants_page_id_space_id_pk" PRIMARY KEY("page_id","space_id")
);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'page_team_grants_page_id_pages_id_fk') THEN
    ALTER TABLE "app_homebase"."page_team_grants" ADD CONSTRAINT "page_team_grants_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'page_team_grants_space_id_spaces_id_fk') THEN
    ALTER TABLE "app_homebase"."page_team_grants" ADD CONSTRAINT "page_team_grants_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "app_homebase"."spaces"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'page_team_grants_granted_by_users_id_fk') THEN
    ALTER TABLE "app_homebase"."page_team_grants" ADD CONSTRAINT "page_team_grants_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "page_team_grants_space_idx" ON "app_homebase"."page_team_grants" USING btree ("space_id");--> statement-breakpoint
-- Eén plek om te lezen wie een pagina via delen mag zien: per persoon en via een team, per pagina en persoon het hoogste
-- niveau. Een team in de prullenbak telt niet mee.
CREATE OR REPLACE VIEW "app_homebase"."effective_page_grants" AS
  SELECT g.page_id, g.user_id, max(g.level) AS level
    FROM (
      SELECT pg.page_id, pg.user_id, pg.level FROM "app_homebase"."page_grants" pg
      UNION ALL
      SELECT t.page_id, m.user_id, t.level
        FROM "app_homebase"."page_team_grants" t
        JOIN "app_homebase"."space_members" m ON m.space_id = t.space_id
        JOIN "app_homebase"."spaces" s ON s.id = t.space_id AND s.deleted_at IS NULL
    ) g
   GROUP BY g.page_id, g.user_id;
