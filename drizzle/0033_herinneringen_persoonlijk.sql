CREATE TABLE "app_homebase"."reminders" (
	"user_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"at" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminders_user_id_page_id_pk" PRIMARY KEY("user_id","page_id")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."reminders" ADD CONSTRAINT "reminders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."reminders" ADD CONSTRAINT "reminders_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminders_at_idx" ON "app_homebase"."reminders" USING btree ("at");--> statement-breakpoint
CREATE INDEX "reminders_page_idx" ON "app_homebase"."reminders" USING btree ("page_id");--> statement-breakpoint
-- R8: bestaande herinneringen (het veld "Herinnering" in je Notities, To Do en Kalender en taken) worden persoonlijke
-- herinneringen van de eigenaar van die database. Daarna verdwijnt het veld; de waarden blijven in de rijen staan,
-- maar worden niet meer gebruikt.
WITH own AS (
  SELECT u.id AS user_id, d.id AS db_id, d.db_schema
  FROM "app_homebase"."users" u
  JOIN "app_homebase"."pages" d ON d.id IN (u.notes_page_id, u.todo_page_id, u.calendar_page_id) AND d.kind = 'database'
), rem AS (
  SELECT own.user_id, own.db_id, e->>'id' AS prop
  FROM own CROSS JOIN LATERAL jsonb_array_elements(coalesce(own.db_schema->'properties', '[]'::jsonb)) e
  WHERE e->>'type' = 'date' AND lower(trim(e->>'name')) = 'herinnering'
)
INSERT INTO "app_homebase"."reminders" (user_id, page_id, at)
SELECT rem.user_id, r.id, left(r.props->rem.prop->>'start', 16)
FROM rem
JOIN "app_homebase"."pages" r ON r.parent_id = rem.db_id AND r.kind = 'row' AND r.deleted_at IS NULL
WHERE jsonb_typeof(r.props->rem.prop) = 'object' AND coalesce(r.props->rem.prop->>'start', '') ~ '^\d{4}-\d{2}-\d{2}'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "app_homebase"."pages" d
SET db_schema = jsonb_set(d.db_schema, '{properties}', (
  SELECT coalesce(jsonb_agg(e ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements(d.db_schema->'properties') WITH ORDINALITY AS x(e, n)
  WHERE NOT (e->>'type' = 'date' AND lower(trim(e->>'name')) = 'herinnering')
))
WHERE d.kind = 'database'
  AND d.id IN (SELECT unnest(ARRAY[notes_page_id, todo_page_id, calendar_page_id]) FROM "app_homebase"."users")
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(d.db_schema->'properties', '[]'::jsonb)) e
              WHERE e->>'type' = 'date' AND lower(trim(e->>'name')) = 'herinnering');
