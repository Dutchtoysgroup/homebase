import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { t } from "../src/lib/teksten.ts";
import { bundleBridge } from "../desktop-blood/bundle.mjs";
import { renderIcon as image } from "../desktop-blood/icon.mjs";

process.chdir(import.meta.dirname);
const cwd = "out/win";
mkdirSync(cwd, { recursive: true });
for (const name of ["windows/package.blood", "windows/main.blood", "pages.blood", "../desktop-blood/navigation.blood", "../desktop-blood/zoom.blood"]) {
  copyFileSync(name, cwd + "/" + name.split("/").pop());
}
mkdirSync("out/app", { recursive: true });
mkdirSync(cwd + "/native", { recursive: true });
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
writeFileSync(cwd + "/Homebase.ico", Buffer.concat(icons));

const keys = {
  Title: "blood.naam", Go: "blood.ga", View: "blood.weergave", Back: "notities.terug",
  Forward: "blood.vooruit", Reload: "blood.herlaad", Larger: "blood.groter", Smaller: "blood.kleiner",
  Reset: "blood.normaal", Offline: "blood.offline", Failed: "blood.webview",
  Help: "blood.hulp", Edit: "blood.bewerk", Undo: "blood.herstel", Redo: "blood.opnieuw", Cut: "blood.knip", Copy: "blood.kopieer",
  Paste: "blood.plak", SelectAll: "blood.selecteer", FullScreen: "blood.volledig", Update: "blood.controleer", Browser: "blood.inBrowser",
  Window: "blood.venster", Minimize: "blood.minimaliseer", Close: "blood.sluit",
  Open: "blood.open", Quit: "blood.stop", TrayTitle: "blood.systeemvak", TrayBody: "blood.systeemvakUitleg",
  Newest: "blood.nieuwste", ReadyTitle: "blood.klaarTitel", ReadyBody: "blood.klaarUitleg", BusyTitle: "blood.bezigTitel",
  BusyBody: "blood.bezigUitleg", UpdateFailed: "blood.mislukt", UpdateFailedBody: "blood.misluktUitleg",
  Work: "mijnWerk.titel", Inbox: "inbox.titel", Boards: "borden.titel", Notes: "notities.titel",
  Focus: "focus.titel", Settings: "instellingen.titel", Retry: "verbinding.opnieuw",
};
const keysForMenu = { Back: "Alt+←", Forward: "Alt+→", Reload: "Ctrl+R", Larger: "Ctrl++", Smaller: "Ctrl+-", Reset: "Ctrl+0",
  Undo: "Ctrl+Z", Redo: "Ctrl+Y", Cut: "Ctrl+X", Copy: "Ctrl+C", Paste: "Ctrl+V", SelectAll: "Ctrl+A", FullScreen: "F11" };
const inMenu = new Set(["Go", "View", "Help", "Edit", "Window"]);
const labels = Object.entries(keys).map(([field, key]) => {
  let label = t(key);
  if (!label) throw new Error(key);
  if (keysForMenu[field]) label += "\t" + keysForMenu[field];
  if (field === "Retry") label = t("blood.offline") + " — " + label;
  if (!/Title$|Body$|Newest|Failed$|Offline/.test(field)) label = label.replaceAll("&", "&&");
  label = label.replace("%@", "%s");
  if (inMenu.has(field)) label = "&" + label;
  return "constexpr wchar_t " + field + "[] = L" + JSON.stringify(label) + ";";
});
const { version } = JSON.parse(readFileSync("../desktop/package.json", "utf8"));
labels.push("constexpr wchar_t Version[] = L" + JSON.stringify(version) + ";");
// Keep the page bridge in the executable, in pieces that every compiler accepts.
await bundleBridge("out/bridge.js", "ascii");
const pieces = readFileSync("out/bridge.js", "utf8").match(/[^]{1,1500}/g).map(p => "L" + JSON.stringify(p));
writeFileSync("out/Bridge.h", "constexpr wchar_t bridgeSource[] =\n" + pieces.join("\n") + ";\n");
writeFileSync("out/Labels.h", "namespace Labels {\n" + labels.join("\n") + "\n}\n");
