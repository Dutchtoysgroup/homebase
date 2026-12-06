import { defineConfig, mergeConfig } from "vitest/config";
import basis from "../../vitest.config";

// Alleen het vullen van het grote bord; hoort niet bij `npm test`.
export default mergeConfig(basis, defineConfig({ test: { include: ["scripts/snelheid/*.test.ts"] } }));
