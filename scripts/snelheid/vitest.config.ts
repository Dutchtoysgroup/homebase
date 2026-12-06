import { defineConfig } from "vitest/config";
import basis from "../../vitest.config.ts";

// Alleen het vullen van het grote bord; hoort niet bij `npm test`. (Niet mergeConfig: die voegt include samen.)
export default defineConfig({ ...basis, test: { ...basis.test, include: ["scripts/snelheid/*.test.ts"] } });
