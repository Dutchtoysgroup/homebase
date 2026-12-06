CREATE TABLE "app_homebase"."board_checklists" (
	"page_id" uuid PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"notes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"done" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"closed_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."board_checklists" ADD CONSTRAINT "board_checklists_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."board_checklists" ADD CONSTRAINT "board_checklists_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;