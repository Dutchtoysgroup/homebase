import pkg from "../../../../package.json";

export const dynamic = "force-dynamic";

/** Welke versie de server draait. Open vensters vergelijken dit met hun eigen versie (zie ChunkReload). */
export function GET() {
  return Response.json(
    { version: pkg.version, deploymentId: process.env.HB_DEPLOYMENT_ID || null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
