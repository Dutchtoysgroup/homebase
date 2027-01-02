import { readFileSync } from "node:fs";

// Keep the original Homebase vector paths, padding and corner radius.
export const bloodIcon = Buffer.from(readFileSync(new URL("../desktop/build/icon.svg", import.meta.url), "utf8")
  .replace("#1d2120", "#ff3547")
  .replace("#121413", "#ac001e")
  .replaceAll("#9ccc3d", "#ffffff"));
