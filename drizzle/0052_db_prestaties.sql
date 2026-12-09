-- 1.48.2: database zuiniger in CU's en opslag, bovenop 0051_snelheid_indexen (1.48.1, draait al in productie).
-- Wat 0051 al deed (page_links + page_links_source_idx, comments_open_threads_idx, page_presence_page_seen_idx,
-- pages_parent_active_idx, pages_space_tree_idx, time_entries_running_idx, page_presence UNLOGGED en de fillfactor
-- van pages en page_presence) staat hier niet nog eens. Alles is idempotent: opnieuw draaien kan geen kwaad.

-- Verwijzingenindex (page_links): de immediate trigger uit 0051 vervangen door een uitgestelde constraint-trigger die
-- alleen verwijzingen naar bestaande pagina's bijhoudt. Uitgesteld, zodat ook verwijzingen naar pagina's die later in
-- dezelfde transactie ontstaan (zoals bij dupliceren) meegaan; alleen bestaande pagina's, zodat losse uuid's (zoals
-- gebruikers in een persoonsveld) geen rijen opleveren en target_id een foreign key kan zijn.
DROP TRIGGER IF EXISTS "pages_page_links" ON "app_homebase"."pages";--> statement-breakpoint
DROP TRIGGER IF EXISTS "pages_links_sync" ON "app_homebase"."pages";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_homebase"."sync_page_links"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  want_text uuid[];
  want_rel uuid[];
  check_doc boolean := (TG_OP = 'INSERT' AND NEW.doc IS NOT NULL)
    OR (TG_OP = 'UPDATE' AND (NEW.doc IS DISTINCT FROM OLD.doc OR NEW.parent_id IS DISTINCT FROM OLD.parent_id));
  check_props boolean := (TG_OP = 'INSERT' AND NEW.kind = 'row' AND NEW.props IS NOT NULL)
    OR (TG_OP = 'UPDATE' AND (NEW.props IS DISTINCT FROM OLD.props OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.parent_id IS DISTINCT FROM OLD.parent_id));
BEGIN
  IF NOT check_doc AND NOT check_props THEN
    RETURN NULL;
  END IF;
  -- Uitgesteld: de pagina kan intussen in dezelfde transactie verwijderd zijn.
  IF NOT EXISTS (SELECT 1 FROM "app_homebase"."pages" WHERE id = NEW.id) THEN
    RETURN NULL;
  END IF;

  IF check_doc THEN
    IF NEW.doc IS NOT NULL THEN
      SELECT coalesce(array_agg(DISTINCT t.id), ARRAY[]::uuid[]) INTO want_text
      FROM regexp_matches(encode(NEW.doc, 'escape'), '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'gi') m
      JOIN "app_homebase"."pages" t ON t.id = m[1]::uuid
      WHERE t.id <> NEW.id AND NEW.parent_id IS DISTINCT FROM t.id;
    ELSE
      want_text := ARRAY[]::uuid[];
    END IF;
    DELETE FROM "app_homebase"."page_links" WHERE source_id = NEW.id AND via = 'tekst' AND NOT (target_id = ANY(want_text));
    IF cardinality(want_text) > 0 THEN
      INSERT INTO "app_homebase"."page_links" (source_id, target_id, via)
      SELECT NEW.id, tid, 'tekst'
      FROM unnest(want_text) AS tid
      WHERE NOT EXISTS (SELECT 1 FROM "app_homebase"."page_links" l WHERE l.source_id = NEW.id AND l.target_id = tid AND l.via = 'tekst')
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  IF check_props THEN
    IF NEW.kind = 'row' AND jsonb_typeof(NEW.props) = 'object' THEN
      SELECT coalesce(array_agg(DISTINCT t.id), ARRAY[]::uuid[]) INTO want_rel
      FROM regexp_matches(NEW.props::text, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'gi') m
      JOIN "app_homebase"."pages" t ON t.id = m[1]::uuid
      WHERE t.id <> NEW.id AND NEW.parent_id IS DISTINCT FROM t.id;
    ELSE
      want_rel := ARRAY[]::uuid[];
    END IF;
    DELETE FROM "app_homebase"."page_links" WHERE source_id = NEW.id AND via = 'relatie' AND NOT (target_id = ANY(want_rel));
    IF cardinality(want_rel) > 0 THEN
      INSERT INTO "app_homebase"."page_links" (source_id, target_id, via)
      SELECT NEW.id, tid, 'relatie'
      FROM unnest(want_rel) AS tid
      WHERE NOT EXISTS (SELECT 1 FROM "app_homebase"."page_links" l WHERE l.source_id = NEW.id AND l.target_id = tid AND l.via = 'relatie')
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  RETURN NULL;
END
$$;--> statement-breakpoint
-- Alleen bij wijzigingen aan de kolommen die ertoe doen: andere updates (updated_at, doc_sv, changed_at) zetten geen
-- uitgestelde trigger-gebeurtenis in de wachtrij.
CREATE CONSTRAINT TRIGGER "pages_links_sync" AFTER INSERT OR UPDATE OF "doc", "props", "kind", "parent_id" ON "app_homebase"."pages"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "app_homebase"."sync_page_links"();--> statement-breakpoint
-- De trigger uit 0051 bewaarde ook verwijzingen naar uuid's die geen pagina (meer) zijn; die eerst opruimen, dan kan
-- target_id een foreign key worden (verwijderde pagina = verwijzingen weg).
DELETE FROM "app_homebase"."page_links" l
WHERE NOT EXISTS (SELECT 1 FROM "app_homebase"."pages" p WHERE p.id = l.target_id);--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'page_links_target_id_pages_id_fk' AND conrelid = '"app_homebase"."page_links"'::regclass) THEN
    ALTER TABLE "app_homebase"."page_links" ADD CONSTRAINT "page_links_target_id_pages_id_fk" FOREIGN KEY ("target_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END
$$;--> statement-breakpoint
-- Pagina's: dubbele indexen weg (pages_space_tree_idx, pages_parent_active_idx en pages_parent_changed_idx dekken ze),
-- zoeken en "recent bewerkt" alleen nog over levende pagina's.
DROP INDEX IF EXISTS "app_homebase"."pages_space_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "app_homebase"."pages_parent_idx";--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'app_homebase' AND indexname = 'pages_search_idx' AND indexdef NOT LIKE '%WHERE%') THEN
    DROP INDEX "app_homebase"."pages_search_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'app_homebase' AND indexname = 'pages_space_updated_idx' AND indexdef NOT LIKE '%WHERE%') THEN
    DROP INDEX "app_homebase"."pages_space_updated_idx";
  END IF;
END
$$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pages_search_idx" ON "app_homebase"."pages" USING gin ("search_vector") WHERE "app_homebase"."pages"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pages_space_updated_idx" ON "app_homebase"."pages" USING btree ("space_id","updated_at" DESC NULLS LAST) WHERE "app_homebase"."pages"."deleted_at" IS NULL AND "app_homebase"."pages"."kind" <> 'row';--> statement-breakpoint
-- Korte Yjs-statusvector: pullDoc hoeft `doc` (groot, TOAST) niet te lezen als er niets nieuws is.
ALTER TABLE "app_homebase"."pages" ADD COLUMN IF NOT EXISTS "doc_sv" bytea;--> statement-breakpoint
-- Logtabellen: BRIN op tijd voor het periodieke opruimen (src/lib/maintenance.ts), bijna geen opslag.
CREATE INDEX IF NOT EXISTS "automation_fired_at_brin" ON "app_homebase"."automation_fired" USING brin ("at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "automation_runs_at_brin" ON "app_homebase"."automation_runs" USING brin ("at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_created_brin" ON "app_homebase"."notifications" USING brin ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "page_versions_created_brin" ON "app_homebase"."page_versions" USING brin ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sent_log_at_brin" ON "app_homebase"."sent_log" USING brin ("at");--> statement-breakpoint
-- Tijdautomatiseringen (elke minuut): alleen de aanstaande dateArrives/recurring.
CREATE INDEX IF NOT EXISTS "board_automations_timed_idx" ON "app_homebase"."board_automations" USING btree ("page_id") WHERE "app_homebase"."board_automations"."enabled" = true AND ("app_homebase"."board_automations"."trigger" ->> 'type') IN ('dateArrives', 'recurring');--> statement-breakpoint
-- Fillfactor voor veel bijgewerkte tabellen (pages en page_presence kregen dit al in 0051): ruimte voor HOT-updates.
ALTER TABLE "app_homebase"."users" SET (fillfactor = 85);--> statement-breakpoint
ALTER TABLE "app_homebase"."notifications" SET (fillfactor = 85);--> statement-breakpoint
-- Werkindex (row_assignees): alleen echte wijzigingen wegschrijven (diff), zodat het wijzigen van status/datum/tekst
-- geen dode tuples of WAL op row_assignees veroorzaakt. De trigger zelf (pages_row_assignees, 0029) blijft.
CREATE OR REPLACE FUNCTION "app_homebase"."sync_row_assignees"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  want uuid[];
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.props IS NOT DISTINCT FROM OLD.props AND NEW.kind = OLD.kind THEN
    RETURN NULL;
  END IF;
  IF NEW.kind = 'row' AND jsonb_typeof(NEW.props) = 'object' THEN
    SELECT coalesce(array_agg(DISTINCT u.id), ARRAY[]::uuid[]) INTO want
    FROM jsonb_each(NEW.props) e
    CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.value) = 'array' THEN e.value ELSE '[]'::jsonb END) v(val)
    JOIN "app_homebase"."users" u ON u.id = (CASE WHEN v.val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v.val::uuid END);
  ELSE
    want := ARRAY[]::uuid[];
  END IF;
  DELETE FROM "app_homebase"."row_assignees" WHERE row_id = NEW.id AND NOT (user_id = ANY(want));
  IF cardinality(want) > 0 THEN
    INSERT INTO "app_homebase"."row_assignees" (row_id, user_id)
    SELECT NEW.id, u
    FROM unnest(want) AS u
    WHERE NOT EXISTS (SELECT 1 FROM "app_homebase"."row_assignees" a WHERE a.row_id = NEW.id AND a.user_id = u)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END
$$;
