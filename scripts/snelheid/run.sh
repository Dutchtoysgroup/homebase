#!/bin/bash
# Snelheidstest (R14/R26): vult de testdatabase met een bord van 1000 items en 300 subitems, bouwt de productieversie,
# start die zoals op Azure (standalone) op poort 3100 en meet in Chromium. Doel: eerste regels binnen 1 seconde.
# Wist de testdatabase homebase_test. Gebruik: bash scripts/snelheid/run.sh [cpu-vertraging]
set -euo pipefail
cd "$(dirname "$0")/../.."
export SNELHEID_DIR="${SNELHEID_DIR:-${TMPDIR:-/tmp}/homebase-snelheid}"
export DATABASE_URL="postgres://homebase:homebase@localhost:5432/homebase_test" AUTH_SECRET=dev-only
APP="$SNELHEID_DIR/app"
mkdir -p "$SNELHEID_DIR" && rm -f "$SNELHEID_DIR/groot-bord.log"

echo "1/4 bord vullen"
npx vitest run --config scripts/snelheid/vitest.config.ts > "$SNELHEID_DIR/vullen.log" 2>&1 || { tail -30 "$SNELHEID_DIR/vullen.log"; exit 1; }
cat "$SNELHEID_DIR/groot-bord.log"

echo "2/4 productieversie bouwen"
npm run build > "$SNELHEID_DIR/build.log" 2>&1 || { tail -30 "$SNELHEID_DIR/build.log"; exit 1; }
rm -rf "$APP" && mkdir -p "$APP"
cp -r .next/standalone/. "$APP/" && cp -r .next/static "$APP/.next/static" && cp -r public "$APP/public"

echo "3/4 server starten"
node scripts/snelheid/cookie.mjs "$SNELHEID_DIR/cookies.json"
(cd "$APP" && PORT=3100 HOSTNAME=127.0.0.1 AUTH_URL=http://localhost:3100 AUTH_TRUST_HOST=true node server.js > "$SNELHEID_DIR/server.log" 2>&1) &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 30); do curl -s -o /dev/null http://localhost:3100/login && break; sleep 1; done

echo "4/4 meten"
NODE_PATH="$(npm root -g)" node scripts/snelheid/meet.cjs "${1:-1}" | tee "$SNELHEID_DIR/meting.json"
