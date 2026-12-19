#!/bin/bash
# M4-meting van de Inbox op de lokale demodata. Gebruik: bash scripts/ux-meting/inbox.sh <oud|toetsen|muis> [breedte] [hoogte]
#   oud      de huidige Inbox (Labs-flag inbox-naar-nul uit voor Sanne), alleen toetsenbord
#   toetsen  Inbox naar nul (flag aan), alleen toetsenbord
#   muis     Inbox naar nul (flag aan), alleen muis; onder 640 px breed aantikken
# Ververst eerst de demodata (scripts/demo/run.sh, alleen een lokale database) en zet de flag lokaal met psql.
# Vereist een draaiende app (npm run dev) met AUTH_DEV_LOGIN=true.
set -euo pipefail
cd "$(dirname "$0")/../.."
modus="${1:-toetsen}"
DB="${DEMO_DATABASE_URL:-postgres://homebase:homebase@localhost:5432/homebase}"
bash scripts/demo/run.sh > /dev/null
# De minuutronde van de app maakt de herinneringen uit de demodata aan; wacht daarop, zodat oud en nieuw dezelfde
# meldingen hebben.
sleep 70
if [ "$modus" = "oud" ]; then
  waarde='{"inbox-naar-nul":{"fase":"uit","testers":[],"uit":[]}}'
else
  id="$(psql "$DB" -At -c "select id from app_homebase.users where email='sanne@exittoys.test'")"
  waarde="{\"inbox-naar-nul\":{\"fase\":\"testers\",\"testers\":[\"$id\"],\"uit\":[]}}"
fi
psql "$DB" -q -c "insert into app_homebase.app_settings(key, value) values ('labs', '$waarde'::jsonb) on conflict (key) do update set value = excluded.value"
node scripts/ux-meting/inbox-naar-nul.cjs "$@"
