CREATE TABLE "app_homebase"."list_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"property_id" text NOT NULL,
	"option_id" text NOT NULL,
	"user_id" uuid,
	"space_id" uuid,
	"level" "app_homebase"."access_level" NOT NULL,
	"granted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_grants_een_ontvanger" CHECK ((user_id IS NULL) <> (space_id IS NULL)),
	CONSTRAINT "list_grants_niveau" CHECK (level IN ('read', 'comment', 'edit'))
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."list_grants" ADD CONSTRAINT "list_grants_database_id_pages_id_fk" FOREIGN KEY ("database_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."list_grants" ADD CONSTRAINT "list_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."list_grants" ADD CONSTRAINT "list_grants_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "app_homebase"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."list_grants" ADD CONSTRAINT "list_grants_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "list_grants_user_uq" ON "app_homebase"."list_grants" USING btree ("database_id","property_id","option_id","user_id") WHERE user_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "list_grants_space_uq" ON "app_homebase"."list_grants" USING btree ("database_id","property_id","option_id","space_id") WHERE space_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "list_grants_user_idx" ON "app_homebase"."list_grants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "list_grants_space_idx" ON "app_homebase"."list_grants" USING btree ("space_id");--> statement-breakpoint
-- Wat per pagina gedeeld is (per persoon en per team): precies de view van migratie 0055. De zijbalk leest deze, zodat
-- een gedeelde lijst daar één regel is en geen honderd notities.
CREATE OR REPLACE VIEW "app_homebase"."direct_page_grants" AS
  SELECT g.page_id, g.user_id, max(g.level) AS level
    FROM (
      SELECT pg.page_id, pg.user_id, pg.level FROM "app_homebase"."page_grants" pg
      UNION ALL
      SELECT t.page_id, m.user_id, t.level
        FROM "app_homebase"."page_team_grants" t
        JOIN "app_homebase"."space_members" m ON m.space_id = t.space_id
        JOIN "app_homebase"."spaces" s ON s.id = t.space_id AND s.deleted_at IS NULL
    ) g
   GROUP BY g.page_id, g.user_id;--> statement-breakpoint
-- Notities die iemand via een gedeelde lijst ziet. Een deling telt alleen zolang de lijst bestaat en een notitielijst is:
-- een verwijderde lijst of een takenlijst geeft dus nooit toegang, ook niet als er nog een deling van over is.
CREATE OR REPLACE VIEW "app_homebase"."list_page_grants" AS
  SELECT p.id AS page_id, r.user_id, max(r.level) AS level, r.database_id, r.option_id
    FROM (
      SELECT lg.database_id, lg.property_id, lg.option_id, lg.user_id, lg.level
        FROM "app_homebase"."list_grants" lg
       WHERE lg.user_id IS NOT NULL
      UNION ALL
      SELECT lg.database_id, lg.property_id, lg.option_id, m.user_id, lg.level
        FROM "app_homebase"."list_grants" lg
        JOIN "app_homebase"."space_members" m ON m.space_id = lg.space_id AND m.user_id <> lg.granted_by
        JOIN "app_homebase"."spaces" s ON s.id = lg.space_id AND s.deleted_at IS NULL
    ) r
    JOIN "app_homebase"."pages" d ON d.id = r.database_id AND d.kind = 'database'
     AND jsonb_path_exists(d.db_schema,
           '$.properties[*] ? (@.id == $p).options[*] ? (@.id == $o && !(@.kind == "task"))',
           jsonb_build_object('p', r.property_id, 'o', r.option_id))
    JOIN "app_homebase"."pages" p ON p.parent_id = r.database_id AND p.kind = 'row' AND p.props ->> r.property_id = r.option_id
   GROUP BY p.id, r.user_id, r.database_id, r.option_id;--> statement-breakpoint
-- Alles samen. Openen, zoeken, meldingen en de API lezen deze view.
CREATE OR REPLACE VIEW "app_homebase"."effective_page_grants" AS
  SELECT g.page_id, g.user_id, max(g.level) AS level
    FROM (
      SELECT d.page_id, d.user_id, d.level FROM "app_homebase"."direct_page_grants" d
      UNION ALL
      SELECT l.page_id, l.user_id, l.level FROM "app_homebase"."list_page_grants" l
    ) g
   GROUP BY g.page_id, g.user_id;
