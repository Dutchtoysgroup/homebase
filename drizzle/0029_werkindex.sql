CREATE TABLE "app_homebase"."row_assignees" (
	"row_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "row_assignees_user_id_row_id_pk" PRIMARY KEY("user_id","row_id")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."row_assignees" ADD CONSTRAINT "row_assignees_row_id_pages_id_fk" FOREIGN KEY ("row_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."row_assignees" ADD CONSTRAINT "row_assignees_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "row_assignees_row_idx" ON "app_homebase"."row_assignees" USING btree ("row_id");--> statement-breakpoint
-- Werkindex bijhouden: na elke nieuwe of gewijzigde rij opnieuw bepalen wie erin genoemd staat. Een personenkolom
-- bewaart een lijst met gebruikers-id's; alles wat in een lijst staat en een bestaande gebruiker is, telt mee. Of het
-- echt een personenkolom is, controleert de app daarna met het schema.
CREATE OR REPLACE FUNCTION "app_homebase"."sync_row_assignees"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.props IS NOT DISTINCT FROM OLD.props AND NEW.kind = OLD.kind THEN
    RETURN NULL;
  END IF;
  DELETE FROM "app_homebase"."row_assignees" WHERE row_id = NEW.id;
  IF NEW.kind = 'row' AND jsonb_typeof(NEW.props) = 'object' THEN
    INSERT INTO "app_homebase"."row_assignees" (row_id, user_id)
    SELECT DISTINCT NEW.id, u.id
    FROM jsonb_each(NEW.props) e
    CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.value) = 'array' THEN e.value ELSE '[]'::jsonb END) v(val)
    JOIN "app_homebase"."users" u ON u.id = (CASE WHEN v.val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v.val::uuid END)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "pages_row_assignees" AFTER INSERT OR UPDATE OF "props", "kind" ON "app_homebase"."pages"
  FOR EACH ROW EXECUTE FUNCTION "app_homebase"."sync_row_assignees"();--> statement-breakpoint
-- Eén keer vullen met wat er al is.
INSERT INTO "app_homebase"."row_assignees" (row_id, user_id)
SELECT DISTINCT p.id, u.id
FROM "app_homebase"."pages" p
CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(p.props) = 'object' THEN p.props ELSE '{}'::jsonb END) e
CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.value) = 'array' THEN e.value ELSE '[]'::jsonb END) v(val)
JOIN "app_homebase"."users" u ON u.id = (CASE WHEN v.val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v.val::uuid END)
WHERE p.kind = 'row'
ON CONFLICT DO NOTHING;
