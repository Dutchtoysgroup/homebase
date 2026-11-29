import { userFromBearer } from "@/lib/api/tokens";
import { handleMcp } from "@/lib/api/mcp";
import { json, readJson, unauthorized } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// MCP-endpoint voor clients met een persoonlijke API-sleutel (Claude Code, Claude Desktop, eigen scripts).
// Zie src/lib/api/mcp.ts. Via Claude.ai loopt het via de DTG Platform-MCP (/platform/mcp).
export async function POST(req: Request) {
  const user = await userFromBearer(req.headers.get("authorization"));
  if (!user) return unauthorized();
  const body = await readJson(req);
  if (typeof body === "symbol") return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Ongeldige JSON" } }, 400);
  const reply = await handleMcp(user, body);
  return reply === null ? new Response(null, { status: 202 }) : json(reply);
}

// Geen server-naar-client-stroom (SSE) en geen sessies.
export async function GET() {
  return json({ error: "Gebruik POST met JSON-RPC." }, 405, { Allow: "POST" });
}
export const DELETE = GET;
