import { sql } from "drizzle-orm";
import { db } from "@/db";
import pkg from "../../../../package.json";

export const dynamic = "force-dynamic";

/**
 * Gezondheid (R2): 200 als de server draait én de database antwoordt, anders 503. Gebruikt door de health check van
 * App Service en de beschikbaarheidstest van Application Insights (infra/main.bicep), die bij uitval een mail sturen.
 * Geeft niets prijs behalve de versie.
 */
export async function GET() {
  const started = Date.now();
  try {
    await Promise.race([db.execute(sql`select 1`), new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000))]);
    return Response.json({ ok: true, version: pkg.version, dbMs: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, version: pkg.version, db: "onbereikbaar" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
