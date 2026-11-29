import { upsertUserFromLogin } from "@/lib/access";
import { userFromMarketingId } from "@/lib/api/tokens";
import { handleMcp } from "@/lib/api/mcp";
import { verifyPlatformRequest } from "@/lib/api/platform";
import { json } from "@/lib/api/http";

export const dynamic = "force-dynamic";

/**
 * De DTG Platform-MCP (dashboard-exit.com/api/mcp) stuurt hier tools/list en tools/call door voor wie Homebase
 * gebruikt, als homebase__<tool>. Ondertekend met PLATFORM_SECRET; de gebruiker is het Marketing-account uit de
 * handtekening, dezelfde identiteit als bij het inloggen via admin.
 */
export async function POST(req: Request) {
  const body = await req.text();
  const actor = verifyPlatformRequest(process.env.PLATFORM_SECRET ?? "", req.headers.get("x-dtg-platform"), "/platform/mcp", body);
  if (!actor) return json({ error: "Ongeldige of verlopen platformhandtekening." }, 401);

  // Wie Homebase nog nooit opende, krijgt nu een account, net als bij de eerste keer inloggen.
  let user = await userFromMarketingId(actor.id);
  if (!user) {
    const created = await upsertUserFromLogin({ entraOid: null, marketingId: actor.id, email: actor.email, name: actor.name || actor.email });
    if (!created.active) return json({ jsonrpc: "2.0", id: 1, result: { tools: [] } });
    user = { id: created.id, isAdmin: created.isAdmin, active: created.active, name: created.name, email: created.email };
  }

  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return json({ error: "Ongeldige JSON." }, 400);
  }
  return json(await handleMcp(user, message));
}
