CREATE TABLE "app_homebase"."user_activity_days" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"via" text NOT NULL,
	CONSTRAINT "user_activity_days_user_id_day_via_pk" PRIMARY KEY("user_id","day","via")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."user_activity_days" ADD CONSTRAINT "user_activity_days_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_activity_days_day_idx" ON "app_homebase"."user_activity_days" USING btree ("day");