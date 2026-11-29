import { userFromBearer } from "@/lib/api/tokens";
import { TOOLS, toolsFor } from "@/lib/api/tools";
import { json } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// Overzicht van de API. Met een sleutel: precies de tools die jij mag gebruiken.
export async function GET(req: Request) {
  const user = await userFromBearer(req.headers.get("authorization"));
  const list = user ? toolsFor(user) : TOOLS.filter((t) => !t.adminOnly);
  return json({
    docs: "/api/v1/openapi.json",
    mcp: "/api/mcp",
    auth: "Authorization: Bearer hb_… (maak een sleutel in Homebase: je naam linksonder → API-sleutels)",
    user: user ? { name: user.name, email: user.email } : null,
    tools: list.map((t) => ({ name: t.name, method: "POST", path: `/api/v1/${t.name}`, write: t.write, description: t.description })),
  });
}
