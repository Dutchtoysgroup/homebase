CREATE TABLE "app_homebase"."board_placements" (
	"board_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"group_id" text NOT NULL,
	"position" integer NOT NULL,
	"placed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_placements_board_id_row_id_pk" PRIMARY KEY("board_id","row_id")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."board_placements" ADD CONSTRAINT "board_placements_board_id_pages_id_fk" FOREIGN KEY ("board_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."board_placements" ADD CONSTRAINT "board_placements_row_id_pages_id_fk" FOREIGN KEY ("row_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_placements_row_idx" ON "app_homebase"."board_placements" USING btree ("row_id");