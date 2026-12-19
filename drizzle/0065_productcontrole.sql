CREATE TABLE "app_homebase"."product_reviews" (
	"first_id" uuid NOT NULL,
	"second_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"verdict" text NOT NULL,
	CONSTRAINT "product_reviews_first_id_second_id_fingerprint_pk" PRIMARY KEY("first_id","second_id","fingerprint")
);
--> statement-breakpoint
ALTER TABLE "app_homebase"."product_reviews" ADD CONSTRAINT "product_reviews_first_id_pages_id_fk" FOREIGN KEY ("first_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_homebase"."product_reviews" ADD CONSTRAINT "product_reviews_second_id_pages_id_fk" FOREIGN KEY ("second_id") REFERENCES "app_homebase"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_reviews_second_idx" ON "app_homebase"."product_reviews" USING btree ("second_id");