import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { t } from "../src/lib/teksten.ts";

// window.homebaseDesktop for both native apps. Include only the texts it uses,
// not the complete dictionary of the web app.
export async function bundleBridge(outfile, charset = "utf8") {
  const source = readFileSync(new URL("bridge.ts", import.meta.url), "utf8");
  const keys = new Set([...source.matchAll(/"([a-zA-Z]+\.[a-zA-Z]+)"/g)].map((m) => m[1]).filter((key) => t(key)));
  const texts = JSON.stringify(Object.fromEntries([...keys].map((key) => [key, t(key)])));
  const contents = "const nl=" + texts + ";export const t=(key,vars={})=>nl[key].replace(/\\{(\\w+)\\}/g,(m,k)=>vars[k]??m);";
  await build({
    entryPoints: [new URL("bridge.ts", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")],
    outfile, bundle: true, minify: true, format: "iife", target: ["safari18", "chrome120"], legalComments: "none",
    charset,
    plugins: [{ name: "texts", setup(b) {
      b.onResolve({ filter: /lib\/teksten$/ }, () => ({ path: "teksten", namespace: "texts" }));
      b.onLoad({ filter: /.*/, namespace: "texts" }, () => ({ contents }));
    } }],
  });
}
