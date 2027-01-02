import type { NextConfig } from "next";
import pkg from "./package.json";
import { compressStatic, compressed, source, usesBrotli } from "./scripts/compress-static";

const production = process.env.NODE_ENV === "production";

/**
 * Eigen id per uitrol (versie + commit). Next.js gebruikt dit om te merken dat een open venster nog de vorige versie
 * heeft: navigeren wordt dan een gewone paginalading, zodat klikken niet meer stil mislukt na een uitrol. Lokaal
 * (zonder GITHUB_SHA) staat het uit. Next.js staat alleen letters, cijfers, - en _ toe: de punten uit de versie
 * worden streepjes (1.5.1-abc1234 → 1-5-1-abc1234), anders faalt de build.
 */
const rawDeploymentId =
  process.env.NEXT_DEPLOYMENT_ID || (process.env.GITHUB_SHA ? `${pkg.version}-${process.env.GITHUB_SHA.slice(0, 7)}` : undefined);
const deploymentId = rawDeploymentId?.replace(/[^A-Za-z0-9_-]/g, "-");

const nextConfig: NextConfig = {
  deploymentId,
  // Ook op de server beschikbaar (zie /api/version), want App Service kent de variabele niet.
  env: { HB_DEPLOYMENT_ID: deploymentId ?? "" },
  // Standalone-build: kleine map met alleen wat nodig is om op Azure App Service te draaien.
  output: "standalone",
  // Homebase gebruikt eigen pictogrammen en afgeschermde profielfoto’s.
  // Geen next/image of openbare beeldproxy. Sharp blijft lokaal voor de iconen
  // van Blood, maar de server heeft de native en Wasm-bibliotheken niet nodig.
  images: { unoptimized: true },
  outputFileTracingExcludes: {
    "next-server": ["**/node_modules/sharp/**/*", "**/node_modules/@img/sharp-*/**/*"],
  },
  poweredByHeader: false,
  // API en MCP, Beheer en de Notion-import staan sinds 1.7.0 onder Instellingen; oude links en bladwijzers blijven werken.
  async redirects() {
    return [
      { source: "/api-sleutels", destination: "/instellingen/api", permanent: true },
      { source: "/beheer/import", destination: "/instellingen/importeren", permanent: true },
      { source: "/beheer", destination: "/instellingen/beheer", permanent: true },
      // De webbèta van Homebase Blood is nu de gewone Homebase; oude links en geïnstalleerde web-apps blijven werken.
      { source: "/blood", destination: "/", permanent: false },
    ];
  },
  compiler: { runAfterProductionCompile: compressStatic },
  async rewrites() {
    return {
      beforeFiles: production ? [{ ...usesBrotli, destination: compressed }] : [],
      afterFiles: production ? [{ source: compressed, destination: "/asset-missing" }] : [],
    };
  },
  // De service worker (pushmeldingen, R23) altijd vers ophalen, anders blijft een oude versie hangen.
  async headers() {
    return [
      ...(production ? [
        { source, headers: [{ key: "Vary", value: "Accept-Encoding" }] },
        { ...usesBrotli, headers: [{ key: "Content-Encoding", value: "br" }] },
        { source: compressed, headers: [{ key: "Content-Encoding", value: "br" }] },
      ] : []),
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      // De lettertypen van de inlogpagina hebben een versie in het adres (scripts/build-login.tsx).
      {
        source: "/fonts/:asset(.*[.]woff2)",
        has: [{ type: "query", key: "v", value: ".+" }],
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      { source: "/blood/:asset(icon-.*[.]png)", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
    ];
  },
  // De Notion-import zet blokken op de server om met BlockNote; die pakketten (en jsdom) laden we als gewone
  // Node-pakketten in plaats van ze te bundelen, anders werken ze niet in servercomponenten en serveracties.
  serverExternalPackages: [
    "@blocknote/server-util",
    "@blocknote/core",
    "@blocknote/react",
    "@blocknote/mantine",
    "@blocknote/xl-multi-column",
    "jsdom",
    // Eén gedeelde Yjs-kopie voor onze code en BlockNote; twee kopieën herkennen elkaars objecten niet.
    "yjs",
    "y-prosemirror",
    "y-protocols",
  ],
  experimental: {
    // Editorwijzigingen gaan als serveractie naar de server; ruim boven de standaard 1 MB.
    serverActions: { bodySizeLimit: "15mb" },
    // Alleen gebruikte iconen en UI-componenten meenemen uit grote pakketten.
    optimizePackageImports: ["lucide-react", "@mantine/core", "@mantine/hooks"],
    // Terug naar een pagina die je net bekeek, komt 30 seconden lang direct uit de cache van de browser. Wijzigingen
    // van jezelf wissen die cache (revalidatePath); de inhoud zelf haalt de editor bij openen meteen bij.
    staleTimes: { dynamic: 30 },
  },
};

export default nextConfig;
