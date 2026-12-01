#!/usr/bin/env bash
# Opstartcommando op Azure App Service: eerst databasemigraties, dan de app.
set -euo pipefail
cd "$(dirname "$0")"
# Zip en Oryx maken kopieën van de symlinks van Turbopack; zonder deze stap laadt BlockNote twee keer.
bash link-externals.sh
node --experimental-strip-types migrate.ts
exec node server.js
