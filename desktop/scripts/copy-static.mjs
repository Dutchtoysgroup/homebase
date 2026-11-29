// Kopieert de niet-TypeScript-bestanden (offline-scherm) naar dist/.
import { cpSync, mkdirSync } from "node:fs";
mkdirSync("dist", { recursive: true });
cpSync("src/offline.html", "dist/offline.html");
