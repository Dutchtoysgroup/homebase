import "server-only";

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });

/**
 * 401 met een verwijzing naar de OAuth-metadata (RFC 9728): zo vindt Claude zelf hoe het moet inloggen als je alleen
 * de URL invult. `resource` is het pad dat werd aangeroepen (/mcp of /api/mcp).
 */
export const unauthorized = (resource: "/mcp" | "/api/mcp" | null = null) => {
  const base = (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");
  const meta = `${base}/.well-known/oauth-protected-resource${resource ?? "/mcp"}`;
  return json(
    { error: "Niet ingelogd. Koppel Homebase als connector (OAuth), of stuur een persoonlijke API-sleutel mee als 'Authorization: Bearer hb_…' (zijbalk → API en MCP)." },
    401,
    { "WWW-Authenticate": `Bearer realm="homebase", resource_metadata="${meta}"`, ...CORS },
  );
};

/** CORS voor de MCP-, OAuth- en metadata-adressen: browserclients (zoals Claude in de browser) mogen ze aanroepen. */
export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};
export const preflight = () => new Response(null, { status: 204, headers: CORS });

/** JSON uit de body, of undefined als die er niet is of niet klopt. */
export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return Symbol.for("invalid");
  }
}

/**
 * Logt een onverwachte fout met een korte foutcode en geeft die code terug. De gebruiker krijgt alleen de code te zien
 * (geen stacktrace of interne details); in de logs van App Service vind je de fout terug op "foutcode <code>".
 */
export function logInternalError(label: string, error: unknown): string {
  const code = crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  console.error(`${label} mislukt [foutcode ${code}]`, error);
  return code;
}

export const internalErrorMessage = (code: string) =>
  `Er ging iets mis in Homebase (foutcode ${code}). Probeer het opnieuw; blijft het misgaan, geef deze code dan door aan de beheerder.`;
