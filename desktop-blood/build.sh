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
blood build --release -o "$contents/MacOS/HomebaseBlood"
cp Info.plist "$contents/"
cp Blood-LICENSE.txt "$resources/"
node --import tsx resources.mjs
plutil -convert binary1 -o "$resources/nl.lproj/Localizable.strings" out/Localizable.strings
iconutil -c icns out/Homebase.iconset -o "$resources/Homebase.icns"
plutil -lint "$contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict --verbose "$app"
ditto -c -k --norsrc --noextattr --keepParent "$app" out/Homebase-Blood-macOS-arm64.zip

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto --noextattr "$app" "$stage/Homebase Blood.app"
ln -s /Applications "$stage/Applications"
hdiutil create -quiet -ov -format UDZO -fs HFS+ -volname "Homebase Blood" \
    -srcfolder "$stage" out/Homebase-Blood-macOS-arm64.dmg
