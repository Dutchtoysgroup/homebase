CREATE TABLE "app_homebase"."page_links" (
	"source_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"via" text NOT NULL,
	CONSTRAINT "page_links_target_id_source_id_via_pk" PRIMARY KEY("target_id","source_id","via")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."page_links" ADD CONSTRAINT "page_links_source_id_pages_id_fk" FOREIGN KEY ("source_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_links_source_idx" ON "app_homebase"."page_links" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "comments_open_threads_idx" ON "app_homebase"."comments" USING btree ("page_id") WHERE "app_homebase"."comments"."parent_id" IS NULL AND "app_homebase"."comments"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "page_presence_page_seen_idx" ON "app_homebase"."page_presence" USING btree ("page_id","seen_at");--> statement-breakpoint
CREATE INDEX "pages_parent_active_idx" ON "app_homebase"."pages" USING btree ("parent_id","position","created_at") WHERE "app_homebase"."pages"."deleted_at" IS NULL AND "app_homebase"."pages"."parent_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "pages_space_tree_idx" ON "app_homebase"."pages" USING btree ("space_id","position","created_at") WHERE "app_homebase"."pages"."deleted_at" IS NULL AND "app_homebase"."pages"."kind" <> 'row';--> statement-breakpoint
CREATE INDEX "time_entries_running_idx" ON "app_homebase"."time_entries" USING btree ("user_id") WHERE "app_homebase"."time_entries"."ended_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "app_homebase"."page_presence" SET UNLOGGED;--> statement-breakpoint
ALTER TABLE "app_homebase"."pages" SET (fillfactor = 85);--> statement-breakpoint
ALTER TABLE "app_homebase"."page_presence" SET (fillfactor = 70);--> statement-breakpoint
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

  IF check_doc THEN
    IF NEW.doc IS NOT NULL THEN
      SELECT coalesce(array_agg(DISTINCT m[1]::uuid), ARRAY[]::uuid[]) INTO want_text
      FROM regexp_matches(encode(NEW.doc, 'escape'), '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'gi') m
      WHERE m[1]::uuid <> NEW.id AND NEW.parent_id IS DISTINCT FROM m[1]::uuid;
    ELSE
      want_text := ARRAY[]::uuid[];
    END IF;
    IF TG_OP = 'UPDATE' THEN
      DELETE FROM "app_homebase"."page_links" WHERE source_id = NEW.id AND via = 'tekst' AND NOT (target_id = ANY(want_text));
    END IF;
    IF cardinality(want_text) > 0 THEN
      INSERT INTO "app_homebase"."page_links" (source_id, target_id, via)
      SELECT NEW.id, tid, 'tekst' FROM unnest(want_text) AS tid
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  IF check_props THEN
    IF NEW.kind = 'row' AND jsonb_typeof(NEW.props) = 'object' THEN
      SELECT coalesce(array_agg(DISTINCT m[1]::uuid), ARRAY[]::uuid[]) INTO want_rel
      FROM regexp_matches(NEW.props::text, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'gi') m
      WHERE m[1]::uuid <> NEW.id AND NEW.parent_id IS DISTINCT FROM m[1]::uuid;
    ELSE
      want_rel := ARRAY[]::uuid[];
    END IF;
    IF TG_OP = 'UPDATE' THEN
      DELETE FROM "app_homebase"."page_links" WHERE source_id = NEW.id AND via = 'relatie' AND NOT (target_id = ANY(want_rel));
    END IF;
    IF cardinality(want_rel) > 0 THEN
      INSERT INTO "app_homebase"."page_links" (source_id, target_id, via)
      SELECT NEW.id, tid, 'relatie' FROM unnest(want_rel) AS tid
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "pages_page_links" AFTER INSERT OR UPDATE OF "doc", "props", "kind", "parent_id" ON "app_homebase"."pages"
  FOR EACH ROW EXECUTE FUNCTION "app_homebase"."sync_page_links"();--> statement-breakpoint
INSERT INTO "app_homebase"."page_links" (source_id, target_id, via)
SELECT DISTINCT p.id, m[1]::uuid, 'tekst'
FROM "app_homebase"."pages" p
CROSS JOIN LATERAL regexp_matches(encode(p.doc, 'escape'), '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'gi') m
WHERE p.doc IS NOT NULL AND m[1]::uuid <> p.id AND p.parent_id IS DISTINCT FROM m[1]::uuid
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "app_homebase"."page_links" (source_id, target_id, via)
SELECT DISTINCT p.id, m[1]::uuid, 'relatie'
FROM "app_homebase"."pages" p
CROSS JOIN LATERAL regexp_matches(p.props::text, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'gi') m
WHERE p.kind = 'row' AND p.props IS NOT NULL AND m[1]::uuid <> p.id AND p.parent_id IS DISTINCT FROM m[1]::uuid
ON CONFLICT DO NOTHING;
