CREATE TABLE "app_homebase"."automation_fired" (
	"automation_id" uuid NOT NULL,
	"key" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_fired_automation_id_key_pk" PRIMARY KEY("automation_id","key")
);
--> statement-breakpoint
CREATE TABLE "app_homebase"."automation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"automation_id" uuid NOT NULL,
	"row_id" uuid,
	"status" text NOT NULL,
	"message" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_homebase"."board_automations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"trigger" jsonb NOT NULL,
	"conditions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"actions" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_run_at" timestamp with time zone,
	"run_count" integer DEFAULT 0 NOT NULL,
	"last_error" text
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."automation_fired" ADD CONSTRAINT "automation_fired_automation_id_board_automations_id_fk" FOREIGN KEY ("automation_id") REFERENCES "app_homebase"."board_automations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."automation_runs" ADD CONSTRAINT "automation_runs_automation_id_board_automations_id_fk" FOREIGN KEY ("automation_id") REFERENCES "app_homebase"."board_automations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."board_automations" ADD CONSTRAINT "board_automations_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."board_automations" ADD CONSTRAINT "board_automations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "automation_runs_automation_idx" ON "app_homebase"."automation_runs" USING btree ("automation_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "board_automations_page_idx" ON "app_homebase"."board_automations" USING btree ("page_id");