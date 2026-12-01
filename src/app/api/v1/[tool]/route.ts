import { userFromBearer } from "@/lib/api/tokens";
import { runTool, ToolError, TOOLS } from "@/lib/api/tools";
import { internalErrorMessage, json, logInternalError, readJson, unauthorized } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// REST-API: POST /api/v1/<tool> met de invoer als JSON-body. Zelfde tools als de MCP; zie /api/v1/openapi.json.
export async function POST(req: Request, { params }: { params: Promise<{ tool: string }> }) {
  const user = await userFromBearer(req.headers.get("authorization"));
  if (!user) return unauthorized();
  const { tool } = await params;
  const body = await readJson(req);
  if (typeof body === "symbol") return json({ error: "Ongeldige JSON." }, 400);
  try {
    return json({ data: (await runTool(user, tool, body ?? {})) ?? null });
  } catch (e) {
    if (e instanceof ToolError) return json({ error: e.message }, e.status);
    const code = logInternalError(`API ${tool}`, e);
    return json({ error: internalErrorMessage(code), errorCode: code }, 500);
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ tool: string }> }) {
  const { tool } = await params;
  const t = TOOLS.find((x) => x.name === tool);
  if (!t) return json({ error: `Onbekende tool "${tool}".` }, 404);
  return json({ error: `Gebruik POST /api/v1/${tool} met een JSON-body.`, description: t.description }, 405, { Allow: "POST" });
}
