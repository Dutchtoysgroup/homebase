#!/usr/bin/env bash
# Maakt na `npm run build` het uitrolpakket voor Azure App Service in deploy/app.zip.
set -euo pipefail
rm -rf deploy && mkdir -p deploy/app
cp -R .next/standalone/. deploy/app/
mkdir -p deploy/app/.next && cp -r .next/static deploy/app/.next/static
[ -d public ] && cp -r public deploy/app/public
# Migraties: SQL-bestanden, het script, en de volledige drizzle-orm en postgres pakketten.
cp -r drizzle deploy/app/drizzle
cp scripts/migrate.ts scripts/startup.sh scripts/link-externals.sh src/db/pg-options.ts deploy/app/
rm -rf deploy/app/node_modules/drizzle-orm deploy/app/node_modules/postgres
cp -r node_modules/drizzle-orm node_modules/postgres deploy/app/node_modules/
# Lokale geheimen nooit meenemen.
rm -f deploy/app/.env*
(
  cd deploy/app
  # Zip volgt symlinks. Een kleine markering volstaat voor pakketten die
  # link-externals.sh bij het starten weer koppelt, ook als het platform
  # lege mappen overslaat. Alleen verwijzingen naar exact hetzelfde pakket.
  shopt -s nullglob
  for dir in .next/node_modules/* .next/node_modules/@*/*; do
    [ -L "$dir" ] || continue
    rel=${dir#.next/node_modules/}
    pkg=$(printf '%s' "$rel" | sed -E 's/-[0-9a-f]{16}$//')
    if [ "$pkg" != "$rel" ] && [ "$dir" -ef "node_modules/$pkg" ]; then
      unlink "$dir"
      mkdir "$dir"
      : > "$dir/.extern"
    fi
  done
  # De migratie gebruikt alleen de uitvoering van Drizzle, geen types of bronkaarten.
  zip -q9r ../app.zip . -x 'node_modules/drizzle-orm/*.map' 'node_modules/drizzle-orm/*.d.ts' 'node_modules/drizzle-orm/*.d.cts'
)
echo "Pakket klaar: deploy/app.zip"
