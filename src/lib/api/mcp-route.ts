import "server-only";
import { userFromBearer } from "./tokens";
import { handleMcp } from "./mcp";
import { CORS, json, preflight, readJson, unauthorized } from "./http";

/**
 * MCP-endpoint. Ook bereikbaar als /mcp (dat is de URL om als connector in Claude toe te voegen). Inloggen met OAuth
 * (Claude-connector) of een persoonlijke API-sleutel. Zonder sleutel een 401 die naar de OAuth-metadata wijst.
 */
export function mcpHandlers(path: "/mcp" | "/api/mcp") {
  return {
    async POST(req: Request) {
      const user = await userFromBearer(req.headers.get("authorization"));
      if (!user) return unauthorized(path);
      const body = await readJson(req);
      if (typeof body === "symbol") return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Ongeldige JSON" } }, 400, CORS);
      const reply = await handleMcp(user, body);
      return reply === null ? new Response(null, { status: 202, headers: CORS }) : json(reply, 200, CORS);
    },
    // Geen server-naar-client-stroom (SSE) en geen sessies.
    async GET(req: Request) {
      const user = await userFromBearer(req.headers.get("authorization"));
      if (!user) return unauthorized(path);
      return json({ error: "Gebruik POST met JSON-RPC." }, 405, { Allow: "POST", ...CORS });
    },
    async DELETE() {
      return new Response(null, { status: 405, headers: { Allow: "POST", ...CORS } });
    },
    OPTIONS: preflight,
  };
}

