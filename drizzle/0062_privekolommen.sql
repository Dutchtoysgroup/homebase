CREATE TABLE "app_homebase"."personal_cells" (
	"column_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"value" text NOT NULL,
	CONSTRAINT "personal_cells_column_id_row_id_pk" PRIMARY KEY("column_id","row_id")
);
--> statement-breakpoint
CREATE TABLE "app_homebase"."personal_columns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."personal_cells" ADD CONSTRAINT "personal_cells_column_id_personal_columns_id_fk" FOREIGN KEY ("column_id") REFERENCES "app_homebase"."personal_columns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."personal_cells" ADD CONSTRAINT "personal_cells_row_id_pages_id_fk" FOREIGN KEY ("row_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."personal_columns" ADD CONSTRAINT "personal_columns_board_id_pages_id_fk" FOREIGN KEY ("board_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."personal_columns" ADD CONSTRAINT "personal_columns_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_cells_row_idx" ON "app_homebase"."personal_cells" USING btree ("row_id");--> statement-breakpoint
CREATE UNIQUE INDEX "personal_column_name" ON "app_homebase"."personal_columns" USING btree ("user_id","board_id","name");