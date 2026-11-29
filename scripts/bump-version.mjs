#!/usr/bin/env node
// Verhoogt de versie van de web-app en de desktop-apps in één keer, zodat ze nooit uit de pas lopen.
//   npm run release -- patch | minor | major | 1.4.0
// Werkt package.json, package-lock.json, desktop/package.json en desktop/package-lock.json bij.
// Na committen en pushen naar main rolt "Uitrollen" de web-app uit en bouwt "Desktop" de apps met dezelfde versie.
import { readFileSync, writeFileSync } from "node:fs";

const soort = process.argv[2] ?? "patch";
const huidig = JSON.parse(readFileSync("package.json", "utf8")).version;
const [ma, mi, pa] = huidig.split(".").map(Number);
const nieuw =
  soort === "major" ? `${ma + 1}.0.0`
  : soort === "minor" ? `${ma}.${mi + 1}.0`
  : soort === "patch" ? `${ma}.${mi}.${pa + 1}`
  : /^\d+\.\d+\.\d+$/.test(soort) ? soort
  : null;
if (!nieuw) {
  console.error(`Onbekend: "${soort}". Gebruik patch, minor, major of een versie als 1.4.0.`);
  process.exit(1);
}

for (const bestand of ["package.json", "desktop/package.json", "package-lock.json", "desktop/package-lock.json"]) {
  const json = JSON.parse(readFileSync(bestand, "utf8"));
  json.version = nieuw;
  if (json.packages?.[""]) json.packages[""].version = nieuw;
  writeFileSync(bestand, JSON.stringify(json, null, 2) + "\n");
}
console.log(`Homebase ${huidig} → ${nieuw} (web en desktop)`);
