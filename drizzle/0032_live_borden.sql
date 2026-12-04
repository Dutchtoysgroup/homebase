ALTER TABLE "app_homebase"."pages" ADD COLUMN "changed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "pages_parent_changed_idx" ON "app_homebase"."pages" USING btree ("parent_id","changed_at");--> statement-breakpoint
-- changed_at bijhouden: alleen bij wijzigingen die een bord of tabel laat zien (niet bij tekst van een rij).
CREATE OR REPLACE FUNCTION "app_homebase"."mark_page_changed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.title IS NOT DISTINCT FROM OLD.title
     AND NEW.props IS NOT DISTINCT FROM OLD.props
     AND NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id
     AND NEW.position IS NOT DISTINCT FROM OLD.position
     AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at
     AND NEW.kind IS NOT DISTINCT FROM OLD.kind
     AND NEW.db_schema IS NOT DISTINCT FROM OLD.db_schema
     AND NEW.icon IS NOT DISTINCT FROM OLD.icon THEN
    NEW.changed_at := OLD.changed_at;
    RETURN NEW;
  END IF;
  NEW.changed_at := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "pages_mark_changed" ON "app_homebase"."pages";
--> statement-breakpoint
CREATE TRIGGER "pages_mark_changed" BEFORE INSERT OR UPDATE ON "app_homebase"."pages"
  FOR EACH ROW EXECUTE FUNCTION "app_homebase"."mark_page_changed"();
--> statement-breakpoint
-- Open borden een seintje geven (kanaal homebase_db, met het id van de database). Dubbele seintjes binnen één
-- transactie voegt PostgreSQL zelf samen.
CREATE OR REPLACE FUNCTION "app_homebase"."notify_database_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.kind = 'row' AND OLD.parent_id IS NOT NULL THEN PERFORM pg_notify('homebase_db', OLD.parent_id::text); END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.changed_at IS NOT DISTINCT FROM OLD.changed_at THEN RETURN NULL; END IF;
  IF NEW.kind = 'row' AND NEW.parent_id IS NOT NULL THEN PERFORM pg_notify('homebase_db', NEW.parent_id::text); END IF;
  IF TG_OP = 'UPDATE' AND OLD.kind = 'row' AND OLD.parent_id IS NOT NULL AND OLD.parent_id IS DISTINCT FROM NEW.parent_id THEN
    PERFORM pg_notify('homebase_db', OLD.parent_id::text);
  END IF;
  IF NEW.kind = 'database' THEN PERFORM pg_notify('homebase_db', NEW.id::text); END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "pages_notify_database" ON "app_homebase"."pages";
--> statement-breakpoint
CREATE TRIGGER "pages_notify_database" AFTER INSERT OR UPDATE OR DELETE ON "app_homebase"."pages"
  FOR EACH ROW EXECUTE FUNCTION "app_homebase"."notify_database_change"();
