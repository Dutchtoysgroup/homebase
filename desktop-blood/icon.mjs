import sharp from "sharp";
import { readFileSync } from "node:fs";

// Keep the original Homebase vector paths, padding and corner radius.
export const bloodIcon = Buffer.from(readFileSync(new URL("../desktop/build/icon.svg", import.meta.url), "utf8")
  .replace("#1d2120", "#ff3547")
  .replace("#121413", "#ac001e")
  .replaceAll("#9ccc3d", "#ffffff"));

// Keep full alpha at small sizes. At larger sizes an indexed PNG represents the
// red gradient very closely without spending bytes on diffusion noise.
export function renderIcon(size) {
  const options = size < 128
    ? { compressionLevel: 9, adaptiveFiltering: true }
    : { compressionLevel: 9, palette: true, effort: 9, dither: 0 };
  return sharp(bloodIcon).resize(size).png(options).toBuffer();
}
