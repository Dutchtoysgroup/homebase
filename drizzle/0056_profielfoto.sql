-- Profielfoto (#45): sleutel van de foto in de bestandsopslag; leeg = initialen. Idempotent, zodat een tweede run niets doet.
ALTER TABLE "app_homebase"."users" ADD COLUMN IF NOT EXISTS "avatar_key" text;
