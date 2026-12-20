import { defineConfig } from "vitest/config";
import basis from "../../vitest.config.ts";

// Alleen het vullen van de demodatabase; hoort niet bij `npm test`. (Niet mergeConfig: die voegt include samen.)
export default defineConfig({ ...basis, test: { ...basis.test, include: ["scripts/demo/*.test.ts"] } });
