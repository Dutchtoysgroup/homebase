CREATE TABLE "app_homebase"."sent_log" (
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sent_log_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "deadline_reminders" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "reminder_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "digest" text DEFAULT 'uit' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."sent_log" ADD CONSTRAINT "sent_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;