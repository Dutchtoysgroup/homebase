CREATE TABLE "app_homebase"."page_visits" (
	"user_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"visited_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_visits_user_id_page_id_pk" PRIMARY KEY("user_id","page_id")
);
--> statement-breakpoint
CREATE TABLE "app_homebase"."space_pins" (
	"user_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "space_pins_user_id_space_id_pk" PRIMARY KEY("user_id","space_id")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."page_visits" ADD CONSTRAINT "page_visits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."page_visits" ADD CONSTRAINT "page_visits_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."space_pins" ADD CONSTRAINT "space_pins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."space_pins" ADD CONSTRAINT "space_pins_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "app_homebase"."spaces"("id") ON DELETE cascade ON UPDATE no action;