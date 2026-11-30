CREATE TYPE "app_homebase"."feedback_kind" AS ENUM('bug', 'feature', 'other');--> statement-breakpoint
CREATE TABLE "app_homebase"."feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "app_homebase"."feedback_kind" NOT NULL,
	"title" text NOT NULL,
	"via" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"issue_number" integer,
	"issue_url" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."feedback" ADD CONSTRAINT "feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feedback_user_at_idx" ON "app_homebase"."feedback" USING btree ("user_id","created_at");