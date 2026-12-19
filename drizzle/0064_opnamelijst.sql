CREATE TABLE "app_homebase"."photo_requests" (
	"shot_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"file_id" uuid,
	CONSTRAINT "photo_requests_shot_id_row_id_pk" PRIMARY KEY("shot_id","row_id")
);
--> statement-breakpoint
CREATE TABLE "app_homebase"."photo_shots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"linked_at" timestamp with time zone,
	"source_url" text
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."photo_requests" ADD CONSTRAINT "photo_requests_shot_id_photo_shots_id_fk" FOREIGN KEY ("shot_id") REFERENCES "app_homebase"."photo_shots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."photo_requests" ADD CONSTRAINT "photo_requests_row_id_pages_id_fk" FOREIGN KEY ("row_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."photo_requests" ADD CONSTRAINT "photo_requests_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "app_homebase"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."photo_shots" ADD CONSTRAINT "photo_shots_board_id_pages_id_fk" FOREIGN KEY ("board_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photo_requests_row_idx" ON "app_homebase"."photo_requests" USING btree ("row_id");--> statement-breakpoint
CREATE INDEX "photo_shots_board_idx" ON "app_homebase"."photo_shots" USING btree ("board_id");