#!/usr/bin/env bash
# Controleert deploy/app.zip zoals App Service hem uitpakt: na link-externals.sh moet elk extern pakket van
# Turbopack naar het echte pakket in node_modules wijzen, en moet de server-editor (BlockNote) laden zonder dat
# een pakket twee keer in het proces komt. Zonder die controle viel de MCP in 1.22.0 stil om.
set -euo pipefail
zip="${1:-deploy/app.zip}"
tmp=$(mktemp -d)
server=""
cleanup() {
  if [ -n "$server" ]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -r -- "$tmp"
}
trap cleanup EXIT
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

# Test de ingepakte standalone-server, inclusief de compressieregels van Next.
# De controle heeft geen database, mail of andere achtergrondtaken nodig.
port=$(node -e 'const s=require("node:net").createServer(); s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
check=$(cd "$(dirname "$0")" && pwd)/check-static.mjs
(
  cd "$tmp"
  export HOSTNAME=127.0.0.1 PORT="$port" AUTH_SECRET=package-test-only AUTH_URL="http://127.0.0.1:$port"
  export DATABASE_URL=postgres://test:test@127.0.0.1:1/build DATABASE_AUTH=local
  export AUTOMATIONS_POLL=off FEEDBACK_MAIL_POLL=off NOTIFICATION_MAIL=off REMINDERS_POLL=off STALE_BOARDS=off WORK_INDEX_CHECK=off
  exec node server.js
) > "$tmp/server.log" 2>&1 &
server=$!
for _ in $(seq 1 50); do
  kill -0 "$server" 2>/dev/null || { tail -20 "$tmp/server.log"; exit 1; }
  if curl -fs --max-time 2 -o /dev/null "http://127.0.0.1:$port/login/licht"; then break; fi
  sleep 0.2
done
curl -fs --max-time 4 -o /dev/null "http://127.0.0.1:$port/login/licht" || { tail -20 "$tmp/server.log"; exit 1; }
(cd "$tmp" && node "$check" "$port")
exit $fout
