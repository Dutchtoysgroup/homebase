#!/usr/bin/env bash
# Package the public assets and the three fixed HTML templates for verification.
# This archive does not contain a server, session cookies or user data.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p blood-beta/out
dir=$(mktemp -d)
trap 'rm -r "$dir"' EXIT
cp -R public/blood "$dir/"
cp src/app/blood/ui.generated.json "$dir/"
node --import tsx --input-type=module -e '
  import { GET } from "./src/app/blood/app.webmanifest/route.ts";
  import { writeFileSync } from "node:fs";
  writeFileSync(process.argv[1], await GET().text());
' "$dir/blood/app.webmanifest"
cp blood-beta/web/VERIFICATIE.md "$dir/"
archive="$PWD/blood-beta/out/Homebase-Blood-Web.zip"
(
  cd "$dir"
  # Use a fixed order, timestamp and permissions for repeatable builds.
  export TZ=UTC LC_ALL=C
  chmod 644 blood/* ui.generated.json VERIFICATIE.md
  touch -t 200001010000 blood/* ui.generated.json VERIFICATIE.md
  zip -q -X -9 ./proof.zip VERIFICATIE.md blood/* ui.generated.json
  mv proof.zip "$archive"
)
