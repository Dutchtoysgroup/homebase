#!/bin/bash
# Snelheidstest (R14/R26): vult de testdatabase met twee grote borden en een dashboard, bouwt de productieversie,
# start die zoals op Azure (standalone) op poort 3100 en meet in Chromium. Doel: eerste regels binnen 1 seconde.
# Wist de lokale testdatabase (standaard homebase_test). Gebruik: bash scripts/snelheid/run.sh [cpu-vertraging]
set -euo pipefail
cd "$(dirname "$0")/../.."
export SNELHEID_DIR="${SNELHEID_DIR:-${TMPDIR:-/tmp}/homebase-snelheid}"
export SNELHEID_PORT="${SNELHEID_PORT:-3100}"
# Houd vullen, aanmelden en meten bij elkaar, ook als de gewone tests een andere database gebruiken.
export TEST_DATABASE_URL="${SNELHEID_DATABASE_URL:-postgres://homebase:homebase@localhost:5432/homebase_test}"
export DATABASE_URL="$TEST_DATABASE_URL" AUTH_SECRET=dev-only
node - <<'JS'
const db = new URL(process.env.TEST_DATABASE_URL);
if (!['localhost', '127.0.0.1'].includes(db.hostname) || !/^\/homebase_(?:test|perf_[a-z0-9_]+)$/.test(db.pathname) || db.search) {
  throw new Error('Gebruik een aparte lokale testdatabase met de naam homebase_test of homebase_perf_<naam>.');
}
const port = Number(process.env.SNELHEID_PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Ongeldige poort.');
const probe = require('node:net').createServer();
probe.listen(port, '127.0.0.1', () => probe.close());
JS
mkdir -p "$SNELHEID_DIR" && rm -f "$SNELHEID_DIR/groot-bord.log"

echo "1/4 borden en dashboard vullen"
npx vitest run --config scripts/snelheid/vitest.config.ts > "$SNELHEID_DIR/vullen.log" 2>&1 || { tail -30 "$SNELHEID_DIR/vullen.log"; exit 1; }
cat "$SNELHEID_DIR/groot-bord.log"

echo "2/4 productieversie bouwen"
npm run build > "$SNELHEID_DIR/build.log" 2>&1 || { tail -30 "$SNELHEID_DIR/build.log"; exit 1; }
APP=$(mktemp -d "$SNELHEID_DIR/app.XXXXXXXX")
SERVER=
cleanup() {
  if [ -n "$SERVER" ]; then
    kill "$SERVER" 2>/dev/null || true
    wait "$SERVER" 2>/dev/null || true
  fi
  rm -rf -- "$APP"
}
trap cleanup EXIT
cp -r .next/standalone/. "$APP/" && cp -r .next/static "$APP/.next/static" && cp -r public "$APP/public"

echo "3/4 server starten"
node scripts/snelheid/cookie.mjs "$SNELHEID_DIR/cookies.json"
export PORT="$SNELHEID_PORT" HOSTNAME=127.0.0.1 AUTH_URL="http://localhost:$SNELHEID_PORT" AUTH_TRUST_HOST=true
(cd "$APP" && exec node server.js) > "$SNELHEID_DIR/server.log" 2>&1 &
SERVER=$!
for _ in $(seq 30); do
  kill -0 "$SERVER" || { tail -20 "$SNELHEID_DIR/server.log"; exit 1; }
  if curl -fs -o /dev/null "$AUTH_URL/login"; then break; fi
  sleep 1
done
curl -fs -o /dev/null "$AUTH_URL/login" || { tail -20 "$SNELHEID_DIR/server.log"; exit 1; }

node scripts/check-static.mjs "$SNELHEID_PORT"

echo "4/4 meten"
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"
node scripts/snelheid/meet.cjs "${1:-1}" | tee "$SNELHEID_DIR/meting.json"
node scripts/snelheid/blood.cjs "${1:-1}"
