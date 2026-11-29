import { protectedResourceMetadata } from "@/lib/oauth";
import { CORS, json, preflight } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// RFC 9728: welke autorisatieserver bij de MCP hoort (standaard de connector-URL /mcp).
export function GET() {
  return json(protectedResourceMetadata("/mcp"), 200, { ...CORS, "Cache-Control": "public, max-age=3600" });
}
export const OPTIONS = preflight;
