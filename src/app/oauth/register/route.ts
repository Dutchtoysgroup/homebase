import { OAuthError, registerClient } from "@/lib/oauth";
import { CORS, json, preflight } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// RFC 7591: open registratie voor publieke clients (PKCE). De echte poort is inloggen en toestemming geven.
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_client_metadata", error_description: "De body moet JSON zijn." }, 400, CORS);
  }
  try {
    return json(await registerClient(body), 201, CORS);
  } catch (e) {
    if (e instanceof OAuthError) return json({ error: e.code, error_description: e.message }, e.status, CORS);
    throw e;
  }
}
export const OPTIONS = preflight;
