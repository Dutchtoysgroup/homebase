import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { bloodIcon } from "./icon.mjs";
import { t } from "../src/lib/teksten.ts";

// Collect only the labels used by this build.
const labels = new Map();
for (const file of ["main.blood", "bridge.m"]) {
  const source = readFileSync(file, "utf8");
  for (const [, key] of source.matchAll(/(?:c|@)"([a-zA-Z]+\.[a-zA-Z]+)"/g)) {
    const value = t(key);
    if (!value) throw new Error("Missing translation: " + key);
    labels.set(key, JSON.stringify(key) + " = " + JSON.stringify(value) + ";");
  }
}
writeFileSync("out/Localizable.strings", [...labels.values()].join("\n") + "\n");

for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const file = "out/Homebase.iconset/icon_" + size + "x" + size + (scale === 2 ? "@2x" : "") + ".png";
    await sharp(bloodIcon).resize(size * scale).png().toFile(file);
  }
}
