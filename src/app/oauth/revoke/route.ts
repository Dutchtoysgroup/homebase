import { revokeToken } from "@/lib/oauth";
import { CORS, preflight } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// RFC 7009: altijd 200, ook voor een onbekende sleutel.
export async function POST(req: Request) {
  const form = new URLSearchParams(await req.text());
  await revokeToken(form.get("token") ?? "");
  return new Response(null, { status: 200, headers: CORS });
}
export const OPTIONS = preflight;
