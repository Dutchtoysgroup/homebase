import { exchangeToken, OAuthError } from "@/lib/oauth";
import { CORS, json, preflight } from "@/lib/api/http";

export const dynamic = "force-dynamic";

async function formOf(req: Request): Promise<URLSearchParams> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return new URLSearchParams(Object.entries(b).map(([k, v]) => [k, String(v)]));
  }
  return new URLSearchParams(await req.text());
}

// Code inwisselen (PKCE) en sleutels verversen.
export async function POST(req: Request) {
  try {
    return json(await exchangeToken(await formOf(req)), 200, { ...CORS, Pragma: "no-cache" });
  } catch (e) {
    if (e instanceof OAuthError) return json({ error: e.code, error_description: e.message }, e.status, CORS);
    throw e;
  }
}
export const OPTIONS = preflight;
