import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { t } from "../src/lib/teksten.ts";
import { bloodIcon } from "../desktop-blood/icon.mjs";

process.chdir(import.meta.dirname);
const windows = process.argv[2] === "windows";
const cwd = "out/core";
mkdirSync(cwd, { recursive: true });
for (const name of ["package.blood", "pages.blood", "../desktop-blood/navigation.blood"]) {
  copyFileSync(name, cwd + "/" + name.split("/").pop());
}
function blood(...args) {
  execFileSync("blood", args, { cwd, stdio: "inherit" });
}
blood("pkg", "lock");
blood("check");
blood("lint");
blood("test");
const image = size => sharp(bloodIcon).resize(size).png().toBuffer();

if (windows) {
  mkdirSync("out/app", { recursive: true });
  blood("build", "homebase", "--emit", "cdylib", "--release", "-o", "../app/HomebaseCore.dll");
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  const icons = [header];
  let offset = header.length;
  for (const [i, size] of sizes.entries()) {
    const png = await image(size);
    const start = 6 + 16 * i;
    header[start] = header[start + 1] = size % 256;
    header.writeUInt16LE(1, start + 4);
    header.writeUInt16LE(32, start + 6);
    header.writeUInt32LE(png.length, start + 8);
    header.writeUInt32LE(offset, start + 12);
    icons.push(png);
    offset += png.length;
  }
  writeFileSync("out/Homebase.ico", Buffer.concat(icons));

  const keys = {
    Title: "blood.naam", Go: "blood.ga", View: "blood.weergave", Back: "notities.terug",
    Forward: "blood.vooruit", Reload: "blood.herlaad", Larger: "blood.groter", Smaller: "blood.kleiner",
    Reset: "blood.normaal", Offline: "blood.offline", Failed: "blood.webview",
    Work: "mijnWerk.titel", Inbox: "inbox.titel", Boards: "borden.titel", Notes: "notities.titel",
    Focus: "focus.titel", Settings: "instellingen.titel", Retry: "verbinding.opnieuw",
  };
  const labels = Object.entries(keys).map(([field, key]) => {
    if (!t(key)) throw new Error(key);
    return "public const string " + field + " = " + JSON.stringify(t(key).replaceAll("&", "&&")) + ";";
  });
  writeFileSync("out/Labels.cs", "static class Labels {\n" + labels.join("\n") + "\n}");
} else {
  mkdirSync("../public/blood", { recursive: true });
  blood("build", "homebase", "--target", "wasm32-unknown-unknown", "--emit", "cdylib", "--release",
    "-o", "../../../public/blood/homebase.wasm");
  chmodSync("../public/blood/homebase.wasm", 0o644);
  for (const size of [32, 180, 192, 512]) writeFileSync("../public/blood/icon-" + size + ".png", await image(size));
  copyFileSync("../desktop-blood/Blood-LICENSE.txt", "../public/blood/Blood-LICENSE.txt");
}
