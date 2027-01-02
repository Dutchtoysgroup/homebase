#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "$(uname -sm)" == "Darwin arm64" ]] || { echo "Apple Silicon vereist." >&2; exit 1; }
blood --version | grep -F 'blood 0.0.30 ' || { echo "Gebruik Blood 0.0.30." >&2; exit 1; }
app="out/Homebase Blood.app"
contents="$app/Contents"
resources="$contents/Resources"

blood check
blood lint
blood test
mkdir -p out/Homebase.iconset "$contents/MacOS" "$resources/nl.lproj"
BLOOD_CPU=generic blood build --release --opt s --lto full -o "$contents/MacOS/HomebaseBlood"
cp Info.plist "$contents/"
cp Blood-LICENSE.txt "$resources/"
node --import tsx resources.mjs
plutil -convert binary1 -o "$resources/nl.lproj/Localizable.strings" out/Localizable.strings
iconutil -c iconset "$resources/Homebase.icns" -o out/Verified.iconset
plutil -lint "$contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict --verbose "$app"
if [[ "${1:-}" != --app-only ]]; then
    ./package.sh
fi
