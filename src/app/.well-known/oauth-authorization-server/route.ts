import { authorizationServerMetadata } from "@/lib/oauth";
import { CORS, json, preflight } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// RFC 8414: waar Claude zich registreert, inlogt en sleutels haalt.
export function GET() {
  return json(authorizationServerMetadata(), 200, { ...CORS, "Cache-Control": "public, max-age=3600" });
}
export const OPTIONS = preflight;
