CREATE TABLE "app_homebase"."mail_mutes" (
	"user_id" uuid NOT NULL,
	"database_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_mutes_user_id_database_id_pk" PRIMARY KEY("user_id","database_id")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."spaces" ADD COLUMN "deadline_mail" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."spaces" ADD COLUMN "deadline_mail_days" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."users" ADD COLUMN "deadline_mail" text DEFAULT 'team' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_homebase"."mail_mutes" ADD CONSTRAINT "mail_mutes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app_homebase"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."mail_mutes" ADD CONSTRAINT "mail_mutes_database_id_pages_id_fk" FOREIGN KEY ("database_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;