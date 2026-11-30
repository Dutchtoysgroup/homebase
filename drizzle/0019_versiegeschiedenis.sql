CREATE TABLE "app_homebase"."page_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"doc" "bytea" NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"edited_by" uuid,
	"edited_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reason" text
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."page_versions" ADD CONSTRAINT "page_versions_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."page_versions" ADD CONSTRAINT "page_versions_edited_by_users_id_fk" FOREIGN KEY ("edited_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_versions_page_idx" ON "app_homebase"."page_versions" USING btree ("page_id","created_at" DESC NULLS LAST);