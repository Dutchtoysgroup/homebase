#!/bin/bash
# Run only on a fresh macOS CI runner after the build and smoke test.
set -euo pipefail
cd "$(dirname "$0")"
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REF:-}" == refs/heads/main ]]
: "${CSC_LINK:?}" "${CSC_KEY_PASSWORD:?}" "${APPLE_API_KEY_P8:?}" "${APPLE_API_KEY_ID:?}" "${APPLE_API_ISSUER:?}"
umask 077
work=$(mktemp -d "$RUNNER_TEMP/blood-sign.XXXXXX")
keychain="$work/signing.keychain-db"
old=$(security default-keychain -d user | sed -E 's/^[[:space:]]*"//;s/"$//')
cleanup() {
    security list-keychains -d user -s "$old" 2>/dev/null || true
    security delete-keychain "$keychain" 2>/dev/null || true
    rm -rf "$work"
}
trap cleanup EXIT
password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security list-keychains -d user -s "$keychain" "$old"
printf %s "$CSC_LINK" | base64 -D > "$work/identity.p12"
printf %s "$APPLE_API_KEY_P8" > "$work/key.p8"
security import "$work/identity.p12" -k "$keychain" -P "$CSC_KEY_PASSWORD" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
unset CSC_LINK CSC_KEY_PASSWORD APPLE_API_KEY_P8 password
identity=$(security find-identity -v -p codesigning "$keychain" | awk '/Developer ID Application:/ {print $2; exit}')
[[ -n "$identity" ]] || { echo "Missing Developer ID Application certificate" >&2; exit 1; }

notarize() {
    xcrun notarytool submit "$1" --key "$work/key.p8" --key-id "$APPLE_API_KEY_ID" \
        --issuer "$APPLE_API_ISSUER" --wait --timeout 20m --output-format json > "$work/result.json"
    /usr/bin/plutil -extract id raw -o - "$work/result.json"
    status=$(/usr/bin/plutil -extract status raw -o - "$work/result.json")
    echo "Apple notarization result for $1 is $status"
    [[ "$status" == Accepted ]] || exit 1
    xcrun stapler staple "$2"
    xcrun stapler validate "$2"
    codesign --verify --strict --verbose "$2"
}

app="out/Homebase Blood.app"
dmg=out/Homebase-Blood-macOS-arm64.dmg
codesign --force --keychain "$keychain" --timestamp --options runtime --sign "$identity" "$app"
codesign --verify --strict --verbose "$app"
ditto -c -k --sequesterRsrc --keepParent "$app" "$work/app.zip"
notarize "$work/app.zip" "$app"
spctl --assess --type execute --verbose=2 "$app"

# Both packages contain an already stapled app. Gatekeeper can also validate
# the outer disk image without first contacting Apple's servers.
(umask 022; ./package.sh)
codesign --force --keychain "$keychain" --timestamp --sign "$identity" "$dmg"
notarize "$dmg" "$dmg"
spctl --assess --type open --context context:primary-signature --verbose=2 "$dmg"
hdiutil verify "$dmg"
