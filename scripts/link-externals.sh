#!/usr/bin/env bash
# Zet de externe pakketten van Turbopack terug als symlink. Gebruik: link-externals.sh [app-map]
#
# Turbopack laadt pakketten uit serverExternalPackages (BlockNote, Yjs) via symlinks met een hash in de naam, zoals
# .next/node_modules/@blocknote/core-85a3538ba2c456a7 -> node_modules/@blocknote/core. Het uitrolpakket is een zip,
# en zip (en daarna Oryx op App Service) maakt van die symlinks gewone kopieën. Dan bestaat @blocknote/core twee keer
# in het proces: één keer via de kopie (onze code) en één keer via node_modules (@blocknote/server-util). BlockNote
# weigert dat ("Duplicate use of selection JSON ID multiple-node") en Yjs-objecten herkennen elkaar niet meer. Daarom
# vervangen we bij het starten elke markering of kopie weer door een symlink naar het echte pakket.
set -euo pipefail
cd "${1:-$(dirname "$0")}"
[ -d .next/node_modules ] || exit 0
shopt -s nullglob
for dir in .next/node_modules/* .next/node_modules/@*/*; do
  [ -L "$dir" ] && continue
  [ -d "$dir" ] || continue
  rel=${dir#.next/node_modules/}
  pkg=$(printf '%s' "$rel" | sed -E 's/-[0-9a-f]{16}$//')
  [ "$pkg" = "$rel" ] && continue # geen hash: geen Turbopack-verwijzing
  if [ ! -d "node_modules/$pkg" ]; then
    echo "link-externals: node_modules/$pkg ontbreekt; $rel blijft een kopie" >&2
    continue
  fi
  rm -rf "$dir"
  ln -s "$PWD/node_modules/$pkg" "$dir"
  echo "link-externals: $rel -> node_modules/$pkg"
done
