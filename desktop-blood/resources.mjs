import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { bundleBridge } from "./bundle.mjs";
import { renderIcon } from "./icon.mjs";
import { t } from "../src/lib/teksten.ts";

// Collect only the labels used by this build.
const labels = new Map();
for (const file of ["main.blood", "bridge.m", "update.m"]) {
  const source = readFileSync(file, "utf8");
  for (const [, key] of source.matchAll(/(?:c|T\(@)"([a-zA-Z]+\.[a-zA-Z]+)"/g)) {
    const value = t(key);
    if (!value) throw new Error("Missing translation: " + key);
    labels.set(key, JSON.stringify(key) + " = " + JSON.stringify(value) + ";");
  }
}
writeFileSync("out/Localizable.strings", [...labels.values()].join("\n") + "\n");

const resources = "out/Homebase Blood.app/Contents/Resources/";
// window.homebaseDesktop, shared with the Windows app.
await bundleBridge(resources + "bridge.js");
copyFileSync("../desktop/src/offline.html", resources + "offline.html");
for (const name of ["trayTemplate.png", "trayTemplate@2x.png"]) copyFileSync("../desktop/resources/" + name, resources + name);

const images = new Map();
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const file = "out/Homebase.iconset/icon_" + size + "x" + size + (scale === 2 ? "@2x" : "") + ".png";
    const width = size * scale;
    if (!images.has(width)) images.set(width, await renderIcon(width));
    writeFileSync(file, images.get(width));
  }
}

// iconutil produces the correct low-resolution ARGB entries and metadata, but
// expands indexed PNGs back to RGBA. Keep its structure and restore those PNGs.
const file = "out/Homebase Blood.app/Contents/Resources/Homebase.icns";
execFileSync("iconutil", ["-c", "icns", "out/Homebase.iconset", "-o", file]);
const data = readFileSync(file);
const chunks = [data.subarray(0, 8)];
for (let offset = 8; offset < data.length;) {
  const size = data.readUInt32BE(offset + 4);
  if (size < 8 || offset + size > data.length) throw new Error("Invalid ICNS chunk");
  const header = data.subarray(offset, offset + 8);
  const body = data.subarray(offset + 8, offset + size);
  const png = body.length >= 24 && body.readUInt32BE() === 0x89504e47;
  const image = png ? images.get(body.readUInt32BE(16)) : undefined;
  const payload = image && image.length < body.length ? image : body;
  header.writeUInt32BE(payload.length + 8, 4);
  chunks.push(header, payload);
  offset += size;
}
const icon = Buffer.concat(chunks);
icon.writeUInt32BE(icon.length, 4);
writeFileSync(file, icon);
