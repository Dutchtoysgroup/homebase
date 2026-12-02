CREATE TABLE "app_homebase"."focus_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	"seconds" integer NOT NULL,
	"pomos" integer DEFAULT 0 NOT NULL,
	"mode" text DEFAULT 'pomo' NOT NULL,
	"page_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "focus_settings" jsonb;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "focus_timer" jsonb;--> statement-breakpoint
ALTER TABLE "app_homebase"."focus_sessions" ADD CONSTRAINT "focus_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."focus_sessions" ADD CONSTRAINT "focus_sessions_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "focus_sessions_user_idx" ON "app_homebase"."focus_sessions" USING btree ("user_id","started_at");