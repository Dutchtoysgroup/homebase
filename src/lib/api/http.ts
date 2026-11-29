import "server-only";

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });

export const unauthorized = () =>
  json(
    { error: "Geen geldige API-sleutel. Maak er een in Homebase (je naam linksonder → API-sleutels) en stuur hem mee als 'Authorization: Bearer hb_…'." },
    401,
    { "WWW-Authenticate": 'Bearer realm="homebase"' },
  );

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
