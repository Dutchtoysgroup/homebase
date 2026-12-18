#!/bin/bash
# Demodata: wist de LOKALE database homebase (of homebase_demo) en vult hem opnieuw met collega's, teams, borden,
# to-do's, meldingen en gedeelde notities (datums relatief aan vandaag), voor de UX-audit. Gebruik: bash scripts/demo/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
export TEST_DATABASE_URL="${DEMO_DATABASE_URL:-postgres://homebase:homebase@localhost:5432/homebase}"
node - <<'JS'
const db = new URL(process.env.TEST_DATABASE_URL);
if (!['localhost', '127.0.0.1'].includes(db.hostname) || !/^\/homebase(?:_demo)?$/.test(db.pathname) || db.search) {
  throw new Error('Alleen een lokale database met de naam homebase of homebase_demo.');
}
JS
npx vitest run --config scripts/demo/vitest.config.ts
