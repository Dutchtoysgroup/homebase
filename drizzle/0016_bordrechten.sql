CREATE TABLE "app_homebase"."board_rules" (
	"page_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"viewers" jsonb,
	"editors" jsonb,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_rules_page_id_target_type_target_id_pk" PRIMARY KEY("page_id","target_type","target_id")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."board_rules" ADD CONSTRAINT "board_rules_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."board_rules" ADD CONSTRAINT "board_rules_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;