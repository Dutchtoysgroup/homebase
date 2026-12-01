import "server-only";
import type { CurrentUser } from "@/lib/access";
import { internalErrorMessage, logInternalError } from "./http";
import { inputSchema, runTool, ToolError, toolsFor } from "./tools";

/**
 * MCP (Model Context Protocol) over HTTP, zonder sessies: elk verzoek is één JSON-RPC-bericht (of een lijst) met een
 * gewoon JSON-antwoord. Genoeg voor Claude, Claude Code en de DTG Platform-MCP. Geen server-naar-client-berichten.
 */

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS =
  "Homebase is de werkplek van de stagiairs van EXIT Toys (pagina's, databases, taken, gedeelde ruimtes). " +
  "Je werkt namens de gebruiker en kunt precies wat die kan. Begin met get_overview om ruimtes en pagina-id's te vinden, " +
  "of search_pages. Pagina-inhoud lees je met get_page en schrijf je met write_page_content (Markdown). " +
  "Rijen in databases vul je op veldnaam; opties op naam. Privé-ruimtes van anderen zijn ook voor beheerders niet zichtbaar.";

type JsonRpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
type Reply = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

export function listTools(user: CurrentUser) {
  return toolsFor(user).map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: inputSchema(t),
    annotations: { readOnlyHint: !t.write, destructiveHint: t.write && /trash|delete|unshare|set_user_active|transfer/.test(t.name), openWorldHint: false },
  }));
}

async function handleOne(user: CurrentUser, msg: JsonRpc): Promise<Reply | null> {
  const id = msg.id ?? null;
  const ok = (result: unknown): Reply => ({ jsonrpc: "2.0", id, result });
  const err = (code: number, message: string): Reply => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return err(-32600, "Ongeldig JSON-RPC-verzoek");
  // Notificaties (zonder id) krijgen geen antwoord.
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "homebase", title: "Homebase", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: listTools(user) });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      try {
        const result = await runTool(user, name, msg.params?.arguments ?? {});
        const structured = result !== null && typeof result === "object" && !Array.isArray(result) ? result : { result };
        return ok({ content: [{ type: "text", text: JSON.stringify(result ?? null) }], structuredContent: JSON.parse(JSON.stringify(structured)), isError: false });
      } catch (e) {
        if (e instanceof ToolError) return ok({ content: [{ type: "text", text: e.message }], isError: true });
        const code = logInternalError(`MCP-tool ${name}`, e);
        return ok({ content: [{ type: "text", text: internalErrorMessage(code) }], structuredContent: { error: internalErrorMessage(code), errorCode: code }, isError: true });
      }
    }
    case "resources/list":
      return ok({ resources: [] });
    case "prompts/list":
      return ok({ prompts: [] });
    default:
      return err(-32601, `Onbekende methode ${msg.method}`);
  }
}

/** Verwerkt een JSON-RPC-body. `null` = alleen notificaties, antwoord met HTTP 202. */
export async function handleMcp(user: CurrentUser, body: unknown): Promise<Reply | Reply[] | null> {
  if (Array.isArray(body)) {
    const replies = (await Promise.all(body.map((m) => handleOne(user, m as JsonRpc)))).filter((r): r is Reply => r !== null);
    return replies.length ? replies : null;
  }
  if (!body || typeof body !== "object") return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Ongeldige JSON" } };
  return handleOne(user, body as JsonRpc);
}
