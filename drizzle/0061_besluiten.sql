CREATE TABLE "app_homebase"."decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"comment_id" uuid,
	"body" text NOT NULL,
	"reason" text NOT NULL,
	"decided_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replaces_id" uuid
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."decisions" ADD CONSTRAINT "decisions_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."decisions" ADD CONSTRAINT "decisions_comment_id_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "app_homebase"."comments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."decisions" ADD CONSTRAINT "decisions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."decisions" ADD CONSTRAINT "decisions_replaces_id_decisions_id_fk" FOREIGN KEY ("replaces_id") REFERENCES "app_homebase"."decisions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "decisions_page_idx" ON "app_homebase"."decisions" USING btree ("page_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "decisions_comment_idx" ON "app_homebase"."decisions" USING btree ("comment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "decisions_replaces_idx" ON "app_homebase"."decisions" USING btree ("replaces_id");