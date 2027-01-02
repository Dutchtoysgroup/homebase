#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="out/Homebase Blood.app"
ditto -c -k --sequesterRsrc --keepParent "$app" out/Homebase-Blood-macOS-arm64.zip

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto "$app" "$stage/Homebase Blood.app"
ln -s /Applications "$stage/Applications"
hdiutil create -quiet -ov -format UDZO -imagekey zlib-level=9 -fs HFS+ -volname "Homebase Blood" \
    -srcfolder "$stage" out/Homebase-Blood-macOS-arm64.dmg
