import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";

// Alleen immutable bestanden met een hash uit de productiebuild.
// Geen aanvragen of persoonsgegevens. Gzip en identity blijven beschikbaar.
const brotli = promisify(brotliCompress);
const pattern = "[a-zA-Z0-9._-]+[.](?:js|css)";
const chunk = new RegExp("^" + pattern + "$");
export const source = "/_next/static/chunks/:chunk(" + pattern + ")";
export const compressed = "/_next/static/br/:chunk";
export const usesBrotli = {
  source,
  has: [{
    type: "header" as const, key: "accept-encoding",
    // Alleen expliciet br zonder lagere voorkeur, dus ook nooit br;q=0.
    value: "(?:[^,]*,)* *[bB][rR] *(?:; *[qQ]=1(?:[.]0{0,3})? *)?(?:,.*)?",
  }],
  missing: [{ type: "header" as const, key: "range" }],
};

export async function compressStatic({ distDir }: { distDir: string }) {
  const dir = join(distDir, "static", "chunks");
  const dest = join(distDir, "static", "br");
  await mkdir(dest, { recursive: true });
  const files = (await readdir(dir)).filter(f => chunk.test(f));
  if (!files.length) throw new Error("Geen statische Next.js-bestanden gevonden");
  // Hoogstens twee compressies tegelijk, ook bij een grote editorbundel.
  async function compress() {
    for (let file = files.pop(); file; file = files.pop()) {
      const data = await readFile(join(dir, file));
      const bytes = await brotli(data, { params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_QUALITY]: 10,
        [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      } });
      await writeFile(join(dest, file), bytes);
    }
  }
  await Promise.all([compress(), compress()]);
}
