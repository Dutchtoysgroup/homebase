import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { t } from "../src/lib/teksten.ts";
import { bundleBridge } from "../desktop-blood/bundle.mjs";
import { renderIcon as image } from "../desktop-blood/icon.mjs";

process.chdir(import.meta.dirname);
const windows = process.argv[2] === "windows";
const cwd = windows ? "out/win" : "out/browser";
mkdirSync(cwd, { recursive: true });
const sources = windows ? ["windows/package.blood", "windows/main.blood", "../desktop-blood/navigation.blood"] : ["package.blood"];
for (const name of [...sources, "pages.blood", "../desktop-blood/zoom.blood"]) {
  copyFileSync(name, cwd + "/" + name.split("/").pop());
}
function blood(...args) {
  execFileSync("blood", args, { cwd, stdio: "inherit" });
}
function check() {
  blood("pkg", "lock");
  blood("check");
  blood("lint");
  blood("test");
}

if (windows) {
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
} else {
  check();
  mkdirSync("../public/blood", { recursive: true });
  blood("build", "homebase", "--target", "wasm32-unknown-unknown", "--emit", "cdylib", "--release",
    "--opt", "z", "--lto", "full", "--wasm-stack-size", "32768", "-o", "../homebase.wasm");
  // Only the two Blood functions, their static strings and startup hook are
  // public. Eliminate runtime exports such as the unused general allocator.
  const api = ["memory", "__wasm_call_ctors", "hb_path", "hb_zoom"];
  writeFileSync("out/web-api.json", JSON.stringify(api.map(name => ({ name, export: name, root: true }))));
  function optimize(tool, args) {
    execFileSync(process.execPath, ["web/node_modules/binaryen/bin/" + tool, ...args], { stdio: "inherit" });
  }
  optimize("wasm-metadce", ["out/homebase.wasm", "--all-features", "-f", "out/web-api.json", "-o", "out/linked.wasm"]);
  optimize("wasm-opt", ["out/linked.wasm", "--all-features", "-Oz", "--strip-producers", "--strip-debug",
    "-o", "../public/blood/homebase.wasm"]);
  chmodSync("../public/blood/homebase.wasm", 0o644);
  for (const size of [32, 180, 192, 512]) writeFileSync("../public/blood/icon-" + size + ".png", await image(size));
  copyFileSync("../desktop-blood/Blood-LICENSE.txt", "../public/blood/Blood-LICENSE.txt");
}
