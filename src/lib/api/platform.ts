import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verzoeken van de DTG Platform-MCP (het marketing dashboard, dashboard-exit.com/api/mcp). Die stuurt tools/list en
 * tools/call door naar /platform/mcp, ondertekend met het gedeelde geheim PLATFORM_SECRET (daar SSO_HOMEBASE_SECRET),
 * gebonden aan richting, pad en de exacte body, 30 seconden geldig. Zelfde vorm als
 * src/lib/platform/signing.ts in marketing-dashboard; houd ze gelijk.
 */
export type PlatformActor = { id: string; name: string; email: string; role: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest = (body: string) => createHash("sha256").update(body).digest("hex");
const signature = (secret: string, payload: string) => createHmac("sha256", secret).update(`dtg-platform-v1:${payload}`).digest("base64url");

export function verifyPlatformRequest(
  secret: string,
  token: string | null,
  path: string,
  body: string,
  now = Math.floor(Date.now() / 1000),
): PlatformActor | null {
  if (secret.length < 32 || !token || token.length > 8192) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expected = Buffer.from(signature(secret, parts[0]));
  const supplied = Buffer.from(parts[1]);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    if (
      p.v !== 1 || p.iss !== "marketing" || p.aud !== "homebase" || p.method !== "POST" || p.path !== path || p.hash !== digest(body) ||
      !Number.isInteger(p.iat) || !Number.isInteger(p.exp) || p.iat > now + 5 || p.exp <= now || p.exp - p.iat !== 30 ||
      !p.actor || typeof p.actor.id !== "string" || !UUID.test(p.actor.id) ||
      ![p.actor.name, p.actor.email, p.actor.role].every((v) => typeof v === "string")
    ) return null;
    return p.actor;
  } catch {
    return null;
  }
}

/** Alleen voor tests: onderteken zoals het marketing dashboard. */
export function signForTest(secret: string, path: string, body: string, actor: PlatformActor, now = Math.floor(Date.now() / 1000)) {
  const payload = Buffer.from(
    JSON.stringify({ v: 1, iss: "marketing", aud: "homebase", method: "POST", path, hash: digest(body), actor, iat: now, exp: now + 30 }),
  ).toString("base64url");
  return `${payload}.${signature(secret, payload)}`;
}
