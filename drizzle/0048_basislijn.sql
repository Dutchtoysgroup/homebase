CREATE TABLE "app_homebase"."board_baselines" (
	"page_id" uuid PRIMARY KEY NOT NULL,
	"rows" jsonb NOT NULL,
	"taken_by" uuid NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."board_baselines" ADD CONSTRAINT "board_baselines_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."board_baselines" ADD CONSTRAINT "board_baselines_taken_by_users_id_fk" FOREIGN KEY ("taken_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;