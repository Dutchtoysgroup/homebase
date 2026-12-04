ALTER TABLE "app_homebase"."pages" ADD COLUMN "extra_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Zoeken in veldwaarden en updates (R44). Tekst uit de velden van een rij: gewone tekst, keuzes op naam (uit het
-- schema van de database), personen op naam. Id's die geen keuze of persoon zijn (relaties) tellen niet mee. Daarna de
-- updates bij de pagina, oudste eerst. Hoogstens 20.000 tekens.
CREATE OR REPLACE FUNCTION "app_homebase"."page_extra_text"(p_id uuid, p_props jsonb, p_parent uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  opts jsonb := '{}'::jsonb;
  parts text[] := '{}';
  v text;
  nm text;
  cm text;
BEGIN
  IF jsonb_typeof(p_props) = 'object' AND p_props <> '{}'::jsonb THEN
    -- Keuzes van de database één keer ophalen, als id -> naam.
    IF p_parent IS NOT NULL THEN
      SELECT coalesce(jsonb_object_agg(opt ->> 'id', opt ->> 'name'), '{}'::jsonb) INTO opts
        FROM "app_homebase"."pages" d
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d.db_schema -> 'properties') = 'array' THEN d.db_schema -> 'properties' ELSE '[]'::jsonb END) pr
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(pr -> 'options') = 'array' THEN pr -> 'options' ELSE '[]'::jsonb END) opt
       WHERE d.id = p_parent AND opt ? 'id';
    END IF;
    FOR v IN
      SELECT e.value #>> '{}' FROM jsonb_each(p_props) e WHERE jsonb_typeof(e.value) = 'string'
      UNION ALL
      SELECT a.v FROM jsonb_each(p_props) e
       CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.value) = 'array' THEN e.value ELSE '[]'::jsonb END) a(v)
    LOOP
      IF v IS NULL OR v = '' THEN CONTINUE; END IF;
      IF opts ? v THEN
        parts := parts || (opts ->> v);
      ELSIF v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT u.name INTO nm FROM "app_homebase"."users" u WHERE u.id = v::uuid;
        IF nm IS NOT NULL THEN parts := parts || nm; END IF;
      ELSIF v !~ '^[a-z]{0,2}[0-9a-f]{10}$' THEN
        parts := parts || v;
      END IF;
    END LOOP;
  END IF;
  SELECT string_agg(c.body, ' ' ORDER BY c.created_at) INTO cm FROM "app_homebase"."comments" c WHERE c.page_id = p_id;
  RETURN left(concat_ws(' ', nullif(array_to_string(parts, ' '), ''), cm), 20000);
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_homebase"."pages_extra_text"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Niets veranderd aan de velden: de oude tekst blijft (updates werken via de trigger op comments).
  IF TG_OP = 'UPDATE' AND NEW.props IS NOT DISTINCT FROM OLD.props AND NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id THEN
    RETURN NEW;
  END IF;
  -- Een nieuwe pagina zonder velden heeft nog geen updates: niets te doen.
  IF TG_OP = 'INSERT' AND (NEW.props IS NULL OR NEW.props = '{}'::jsonb) THEN
    RETURN NEW;
  END IF;
  NEW.extra_text := coalesce("app_homebase"."page_extra_text"(NEW.id, NEW.props, NEW.parent_id), '');
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "pages_extra_text" BEFORE INSERT OR UPDATE OF "props", "parent_id" ON "app_homebase"."pages"
  FOR EACH ROW EXECUTE FUNCTION "app_homebase"."pages_extra_text"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_homebase"."comments_extra_text"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.page_id ELSE NEW.page_id END;
BEGIN
  UPDATE "app_homebase"."pages" p
     SET extra_text = coalesce("app_homebase"."page_extra_text"(p.id, p.props, p.parent_id), '')
   WHERE p.id = target;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER "comments_extra_text" AFTER INSERT OR DELETE OR UPDATE OF "body" ON "app_homebase"."comments"
  FOR EACH ROW EXECUTE FUNCTION "app_homebase"."comments_extra_text"();--> statement-breakpoint
-- Eén keer vullen met wat er al is.
UPDATE "app_homebase"."pages" p
   SET extra_text = coalesce("app_homebase"."page_extra_text"(p.id, p.props, p.parent_id), '')
 WHERE p.kind = 'row' OR EXISTS (SELECT 1 FROM "app_homebase"."comments" c WHERE c.page_id = p.id);--> statement-breakpoint
ALTER TABLE "app_homebase"."pages" DROP COLUMN "search_vector";--> statement-breakpoint
ALTER TABLE "app_homebase"."pages" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('dutch', coalesce(title, '')), 'A') || setweight(to_tsvector('dutch', coalesce(search_text, '')), 'B') || setweight(to_tsvector('dutch', coalesce(extra_text, '')), 'C')) STORED;--> statement-breakpoint
CREATE INDEX "pages_search_idx" ON "app_homebase"."pages" USING gin ("search_vector");
