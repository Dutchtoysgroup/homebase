import { protectedResourceMetadata } from "@/lib/oauth";
import { CORS, json, preflight } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// RFC 9728 per resource: /.well-known/oauth-protected-resource/mcp en …/api/mcp.
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = `/${(await params).path.join("/")}`;
  if (path !== "/mcp" && path !== "/api/mcp") return json({ error: "Onbekende resource." }, 404, CORS);
  return json(protectedResourceMetadata(path), 200, { ...CORS, "Cache-Control": "public, max-age=3600" });
}
export const OPTIONS = preflight;
