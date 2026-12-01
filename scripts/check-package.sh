#!/usr/bin/env bash
# Controleert deploy/app.zip zoals App Service hem uitpakt: na link-externals.sh moet elk extern pakket van
# Turbopack naar het echte pakket in node_modules wijzen, en moet de server-editor (BlockNote) laden zonder dat
# een pakket twee keer in het proces komt. Zonder die controle viel de MCP in 1.22.0 stil om.
set -euo pipefail
zip="${1:-deploy/app.zip}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unzip -q "$zip" -d "$tmp"
bash "$tmp/link-externals.sh" "$tmp" >/dev/null

fout=0
shopt -s nullglob
for dir in "$tmp"/.next/node_modules/* "$tmp"/.next/node_modules/@*/*; do
  rel=${dir#"$tmp"/.next/node_modules/}
  pkg=$(printf '%s' "$rel" | sed -E 's/-[0-9a-f]{16}$//')
  [ "$pkg" = "$rel" ] && continue
  if [ "$(cd "$dir" && pwd -P)" != "$(cd "$tmp/node_modules/$pkg" 2>/dev/null && pwd -P)" ]; then
    echo "FOUT: .next/node_modules/$rel wijst niet naar node_modules/$pkg" >&2
    fout=1
  fi
done

# Laad de externe BlockNote-pakketten zoals de server dat doet (vanuit .next/server/chunks), in één proces.
mkdir -p "$tmp/.next/server/chunks"
cat > "$tmp/.next/server/chunks/check-externals.mjs" <<'EOF'
import { readdirSync } from "node:fs";
const root = new URL("../../node_modules/@blocknote/", import.meta.url);
const names = readdirSync(root).map((n) => `@blocknote/${n}`);
// core vóór server-util: in die volgorde liep productie vast.
const rank = (n) => (n.includes("/core-") ? 0 : n.includes("/server-util-") ? 1 : 2);
names.sort((a, b) => rank(a) - rank(b));
for (const n of names) await import(n);
const util = names.find((n) => n.includes("/server-util-"));
const { ServerBlockNoteEditor } = await import(util);
const { getDocument } = await import(`${util}/dom`);
const ed = ServerBlockNoteEditor.create({}, getDocument());
const blocks = await ed.tryParseMarkdownToBlocks("# Kop\n\nTekst");
if (blocks.length !== 2) throw new Error("server-editor gaf onverwachte blokken");
console.log(`Server-editor laadt (${names.length} BlockNote-pakketten)`);
EOF
if ! node "$tmp/.next/server/chunks/check-externals.mjs"; then
  echo "FOUT: de server-editor laadt niet in het uitrolpakket" >&2
  fout=1
fi
exit $fout
