// Controleer de echte HTTP-respons van een lokale uitrol, inclusief decodering.
// Aanroep vanuit de hoofdmap met de poort van een draaiende productiebuild.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 0 && port < 65536, "Geef een lokale poort op");
const dir = ".next/static/chunks";
const url = "http://127.0.0.1:" + port + "/_next/static/chunks/";
const assets = (await readdir(dir)).filter(f => /[.](js|css)$/.test(f));
assert(assets.length > 0);

async function get(name, accept, options = {}) {
  const res = await fetch(url + name, {
    redirect: "error", signal: AbortSignal.timeout(10000), ...options,
    headers: { "accept-encoding": accept, ...options.headers },
  });
  assert.match(res.headers.get("vary") ?? "", /accept-encoding/i);
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, encoding: res.headers.get("content-encoding"), headers: res.headers, bytes };
}

let largest = "", maxSize = 0;
for (const name of assets) {
  const original = await readFile(join(dir, name));
  const compressed = await readFile(join(".next/static/br", name));
  assert(brotliDecompressSync(compressed).equals(original), name);
  const { status, encoding, headers, bytes } = await get(name, "gzip, deflate, br, zstd");
  assert.equal(status, 200);
  assert.equal(encoding, "br", name);
  assert.match(headers.get("cache-control"), /immutable/);
  assert.match(headers.get("content-type"), name.endsWith(".js") ? /javascript/ : /text\/css/);
  assert.equal(Number(headers.get("content-length")), compressed.length);
  assert(bytes.equals(original), name);
  if (original.length > maxSize) { largest = name; maxSize = original.length; }
}

const file = await readFile(join(dir, largest));
for (const [accept, coding] of [["identity", null], ["gzip, br;q=0", "gzip"], ["gzip", "gzip"], ["br;q=1.0", "br"]]) {
  const { encoding, bytes } = await get(largest, accept);
  assert.equal(encoding, coding);
  assert(bytes.equals(file));
}
const partial = await get(largest, "br", { headers: { range: "bytes=0-63" } });
assert.equal(partial.status, 206);
assert(partial.bytes.equals(file.subarray(0, 64)));
const head = await get(largest, "br", { method: "HEAD" });
assert.equal(head.encoding, "br");
assert.equal(head.bytes.length, 0);
const cached = await get(largest, "br", { cache: "no-cache", headers: { "if-none-match": head.headers.get("etag") } });
assert.equal(cached.status, 304);
const old = await get("old-release.js", "br");
assert.equal(old.status, 404);
assert.match(old.headers.get("cache-control"), /no-store/);
console.log("Alle " + assets.length + " statische bestanden, gzip, identity, bereik, HEAD, 304 en 404 gecontroleerd.");
