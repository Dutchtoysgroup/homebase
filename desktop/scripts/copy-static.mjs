// Kopieert de niet-TypeScript-bestanden (offline-scherm, iconen voor de menubalk en de taakbalk) naar dist/.
import { cpSync, mkdirSync } from "node:fs";
mkdirSync("dist", { recursive: true });
cpSync("src/offline.html", "dist/offline.html");
cpSync("resources", "dist/resources", { recursive: true });
