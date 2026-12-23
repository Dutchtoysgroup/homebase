#!/bin/bash
# M4-meting van de Inbox op de lokale demodata. Gebruik: bash scripts/ux-meting/inbox.sh <oud|toetsen|muis> [breedte] [hoogte]
#   oud      de huidige Inbox (Labs-flag inbox-naar-nul uit voor Sanne), alleen toetsenbord
#   toetsen  Inbox naar nul (flag aan), alleen toetsenbord
#   muis     Inbox naar nul (flag aan), alleen muis; onder 640 px breed aantikken
# Met MELDINGEN=20 komen er meldingen bij tot dat aantal, over dezelfde items: de M4-meting uit docs/ux-visie.md hoofdstuk 7.
# Ververst eerst de demodata (scripts/demo/run.sh, alleen een lokale database) en zet de flag lokaal met psql.
# Vereist een draaiende app (npm run dev) met AUTH_DEV_LOGIN=true.
set -euo pipefail
cd "$(dirname "$0")/../.."
modus="${1:-toetsen}"
DB="${DEMO_DATABASE_URL:-postgres://homebase:homebase@localhost:5432/homebase}"
bash scripts/demo/run.sh > /dev/null
# De demodata heeft herinneringen die de minuutronde van de app ergens tijdens een meting als melding zou bezorgen.
# Haal ze weg, zodat oud en nieuw altijd met dezelfde 10 meldingen beginnen.
psql "$DB" -q -c "delete from app_homebase.reminders"
if [ -n "${MELDINGEN:-}" ]; then
  psql "$DB" -q -v n="$MELDINGEN" <<'SQL'
set search_path=app_homebase;
with ik as (select id from users where email='sanne@exittoys.test'),
open as (select n.*, row_number() over (order by created_at desc) r, count(*) over () totaal from notifications n join ik on n.user_id=ik.id where read_at is null)
insert into notifications(user_id, actor_id, kind, page_id, space_id, details, created_at)
select o.user_id, o.actor_id, o.kind, o.page_id, o.space_id, o.details, o.created_at - g * interval '3 minutes'
from open o cross join generate_series(1, 5) g where (g - 1) * o.totaal + o.r <= :n - o.totaal;
SQL
fi
if [ "$modus" = "oud" ]; then
  waarde='{"inbox-naar-nul":{"fase":"uit","testers":[],"uit":[]}}'
else
  id="$(psql "$DB" -At -c "select id from app_homebase.users where email='sanne@exittoys.test'")"
  waarde="{\"inbox-naar-nul\":{\"fase\":\"testers\",\"testers\":[\"$id\"],\"uit\":[]}}"
fi
psql "$DB" -q -c "insert into app_homebase.app_settings(key, value) values ('labs', '$waarde'::jsonb) on conflict (key) do update set value = excluded.value"
node scripts/ux-meting/inbox-naar-nul.cjs "$@"
