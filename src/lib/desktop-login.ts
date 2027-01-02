import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { desktopLoginCodes, users } from "@/db/schema";

/**
 * Inloggen in de desktop-app via de gewone browser van de gebruiker (vanaf 1.5.0).
 *
 * Het app-venster heeft een eigen cookie-opslag, dus wie in de browser al is ingelogd (in Homebase of op het
 * platformdashboard, waarvoor de SSO van admin al werkt), moest in de app opnieuw inloggen. Nu:
 *
 *   1. De app maakt een PKCE-verifier en een state, start een kleine server op 127.0.0.1 (willekeurige poort) en opent
 *      in de browser /desktop/login?poort=…&state=…&challenge=SHA256(verifier).
 *   2. De browser logt in zoals altijd (al ingelogd: meteen door; anders met Microsoft of via de SSO van admin).
 *   3. /desktop/login maakt een eenmalige code van twee minuten, gekoppeld aan de gebruiker en de challenge, en stuurt
 *      de browser naar http://127.0.0.1:<poort>/homebase-login?code=…&state=…
 *   4. De app controleert de state en laat het eigen venster POST /desktop/login/inwisselen doen met code en verifier.
 *      Daar maakt NextAuth (provider "desktop" in src/auth.ts) de sessie en zet de inlogcookie, in de cookie-opslag
 *      van de app. Het sessietoken staat dus nooit in een adres; de code alleen, en die is zonder verifier niets waard.
 *
 * Waarom een loopback-poort en geen eigen URL-schema voor de code: het werkt in elke browser zonder vraag "App
 * openen?", ook in de ontwikkel-app (die geen schema kan registreren), en de code komt altijd bij precies dit
 * exemplaar van de app aan, niet bij een oudere installatie die hetzelfde schema heeft geclaimd (RFC 8252 §7.3).
 * Het schema homebase:// gebruikt de app alleen om zichzelf naar voren te halen; daar gaat niets geheims doorheen.
 */

export const CODE_TTL_MS = 2 * 60 * 1000;
export const LOOPBACK_PATH = "/homebase-login";

const sha256hex = (s: string) => createHash("sha256").update(s).digest("hex");

export class DesktopLoginError extends Error {}

export type DesktopLoginRequest = { poort: number; state: string; challenge: string };

/** Controleert de parameters van /desktop/login. null als er iets niet klopt (dan niets terugsturen). */
export function parseDesktopLogin(params: URLSearchParams): DesktopLoginRequest | null {
  const poortText = params.get("poort") ?? "";
  const poort = Number(poortText);
  const state = params.get("state") ?? "";
  const challenge = params.get("challenge") ?? "";
  if (!/^\d{4,5}$/.test(poortText) || poort < 1024 || poort > 65535) return null;
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(state)) return null;
  // S256 in base64url zonder opvulling is altijd precies 43 tekens.
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return null;
  return { poort, state, challenge };
}

/** Het adres op de eigen computer waar de app de code ophaalt. Alleen 127.0.0.1, nooit een ander adres. */
export function loopbackUrl(req: DesktopLoginRequest, code: string): string {
  const u = new URL(`http://127.0.0.1:${req.poort}${LOOPBACK_PATH}`);
  u.searchParams.set("code", code);
  u.searchParams.set("state", req.state);
  return u.toString();
}

/**
 * Een eenmalige code van twee minuten voor deze gebruiker en deze challenge. `loginVia` is de route waarmee de browser
 * is ingelogd (bijvoorbeeld "microsoft-entra-id" of "sso"): de sessie in de app neemt die over, zodat de melding over
 * de oude inlog (src/lib/oude-login.ts) in de app hetzelfde werkt als in de browser.
 */
export async function issueDesktopCode(userId: string, challenge: string, loginVia: string | null = null): Promise<string> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new DesktopLoginError("ongeldige challenge");
  const code = randomBytes(32).toString("base64url");
  await db.insert(desktopLoginCodes).values({
    codeHash: sha256hex(code),
    userId,
    codeChallenge: challenge,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
    loginVia: loginVia?.slice(0, 40) ?? null,
  });
  // Opruimen: codes die al een tijd verlopen zijn.
  await db.delete(desktopLoginCodes).where(lt(desktopLoginCodes.expiresAt, new Date(Date.now() - 60 * 60 * 1000)));
  return code;
}

function pkceOk(verifier: string, challenge: string) {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Wisselt een code in. Geeft de gebruiker terug, of gooit DesktopLoginError: onbekend, verlopen, al gebruikt, verkeerde
 * verifier of account uitgezet. Een verkeerde verifier verbruikt de code niet (anders kan wie de code ziet, de echte
 * app blokkeren); raden is met 256 bits toch kansloos.
 */
export async function redeemDesktopCode(
  code: string,
  verifier: string,
): Promise<{ id: string; email: string; name: string; loginVia: string | null }> {
  if (!code || code.length > 200) throw new DesktopLoginError("geen code");
  const row = await db.query.desktopLoginCodes.findFirst({ where: eq(desktopLoginCodes.codeHash, sha256hex(code)) });
  if (!row) throw new DesktopLoginError("onbekende code");
  if (row.usedAt) throw new DesktopLoginError("code is al gebruikt");
  if (row.expiresAt < new Date()) throw new DesktopLoginError("code is verlopen");
  if (!pkceOk(verifier, row.codeChallenge)) throw new DesktopLoginError("verifier klopt niet");
  const claimed = await db
    .update(desktopLoginCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(desktopLoginCodes.codeHash, row.codeHash), isNull(desktopLoginCodes.usedAt)))
    .returning({ c: desktopLoginCodes.codeHash });
  if (!claimed.length) throw new DesktopLoginError("code is al gebruikt");
  const user = await db.query.users.findFirst({
    where: eq(users.id, row.userId),
    columns: { id: true, email: true, name: true, active: true, isTest: true },
  });
  if (!user?.active) throw new DesktopLoginError("account staat uit");
  if (user.isTest) throw new DesktopLoginError("testgebruikers kunnen niet inloggen");
  return { id: user.id, email: user.email, name: user.name, loginVia: row.loginVia };
}

/** Het venster van de desktop-app herkennen aan de user-agent (HomebaseDesktop/x.y.z of HomebaseBlood/x.y.z). */
export function desktopVersion(userAgent: string | null): string | null {
  return userAgent?.match(/Homebase(?:Desktop|Blood)\/(\d+\.\d+\.\d+)/)?.[1] ?? null;
}

/** Of deze versie van de app via de browser kan inloggen (1.5.0 en nieuwer). Homebase Blood 0.x kon dat nog niet. */
export function supportsBrowserLogin(version: string | null): boolean {
  if (!version) return false;
  const [a = 0, b = 0] = version.split(".").map(Number);
  return a > 1 || (a === 1 && b >= 5);
}
