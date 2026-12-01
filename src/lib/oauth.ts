import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { oauthClients, oauthCodes, oauthTokens, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";

/**
 * OAuth 2.1 voor de MCP-connector, zodat Homebase in Claude (Chat, Cowork, Code) te koppelen is met alleen een URL:
 *
 *   1. Claude vindt de metadata (RFC 9728 en RFC 8414) via de 401 op /mcp.
 *   2. Claude registreert zich (RFC 7591, open registratie, alleen publieke clients met PKCE).
 *   3. De gebruiker logt in (via admin, zoals altijd) en geeft toestemming op /oauth/authorize.
 *   4. Claude wisselt de code in (PKCE S256) en krijgt een toegangssleutel (1 uur) en een verversingssleutel (90 dagen).
 *
 * De sleutel handelt namens de gebruiker, met precies diens rechten (dezelfde tools als /api/mcp). Alleen hashes in de
 * database. Intrekken kan in Homebase (zijbalk → API en MCP → Gekoppelde apps).
 */

export const SCOPE = "homebase";
export const ACCESS_TTL_MS = 60 * 60 * 1000;
export const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const random = (bytes = 32) => randomBytes(bytes).toString("base64url");

export class OAuthError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
  }
}

/** Basisadres van Homebase zoals de buitenwereld het ziet (achter App Service is req.url intern). */
export function origin(): string {
  return (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");
}
export const MCP_PATHS = ["/mcp", "/api/mcp"] as const;

// --- Redirect-adressen ---------------------------------------------------------------------

/** https overal; http alleen naar de eigen computer; eigen schema's (claude://) alleen voor native apps. */
export function allowedRedirect(uri: string, applicationType: string | null): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol === "https:") return applicationType === "web" ? !loopback : true;
  if (u.protocol === "http:") return loopback && applicationType !== "web";
  return applicationType !== "web" && /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !["javascript:", "data:", "file:", "vbscript:"].includes(u.protocol);
}

// --- Registratie (RFC 7591) ----------------------------------------------------------------

export async function registerClient(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  const applicationType = b.application_type === undefined ? null : b.application_type;
  if (applicationType !== null && applicationType !== "web" && applicationType !== "native") {
    throw new OAuthError("invalid_client_metadata", "application_type moet 'web' of 'native' zijn.");
  }
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === "string" && u.length < 2000 && allowedRedirect(u, applicationType as string | null))) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris moet een lijst geldige adressen zijn (https, of http naar localhost).");
  }
  const method = b.token_endpoint_auth_method ?? "none";
  if (method !== "none") throw new OAuthError("invalid_client_metadata", "Alleen publieke clients met PKCE (token_endpoint_auth_method none).");
  const clientName = typeof b.client_name === "string" ? b.client_name.trim().slice(0, 120) || null : null;
  const clientId = `hbc_${random(18)}`;
  await db.insert(oauthClients).values({ clientId, clientName, redirectUris: uris as string[], applicationType: applicationType as string | null });
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: clientName ?? undefined,
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    application_type: applicationType ?? undefined,
  };
}

// --- Toestemming en code -------------------------------------------------------------------

export interface AuthorizeRequest {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scope: string;
  resource: string | null;
}

/**
 * Controleert een autorisatieverzoek. Een fout in client of redirect_uri mag nooit naar die redirect_uri (die is dan
 * niet te vertrouwen): die komt als `fatal` terug en de pagina toont hem zelf. Andere fouten gaan netjes terug naar de client.
 */
export async function checkAuthorize(params: Record<string, string | undefined>): Promise<
  { ok: true; req: AuthorizeRequest } | { ok: false; fatal: true; message: string } | { ok: false; fatal: false; redirect: string }
> {
  const clientId = params.client_id ?? "";
  const client = clientId ? await db.query.oauthClients.findFirst({ where: eq(oauthClients.clientId, clientId) }) : undefined;
  if (!client) return { ok: false, fatal: true, message: "Deze app is niet (meer) bekend bij Homebase. Voeg de koppeling opnieuw toe." };
  const redirectUri = params.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : "");
  if (!client.redirectUris.includes(redirectUri)) return { ok: false, fatal: true, message: "Het terugkeeradres van deze app klopt niet." };

  const back = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set("error", error);
    u.searchParams.set("error_description", description);
    if (params.state) u.searchParams.set("state", params.state);
    u.searchParams.set("iss", origin());
    return { ok: false as const, fatal: false as const, redirect: u.toString() };
  };
  if (params.response_type !== "code") return back("unsupported_response_type", "Alleen response_type=code.");
  if (!params.code_challenge || params.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(params.code_challenge)) {
    return back("invalid_request", "PKCE met S256 is verplicht.");
  }
  const scope = (params.scope ?? SCOPE).split(/\s+/).filter(Boolean);
  if (scope.some((s) => s !== SCOPE && s !== "openid" && s !== "offline_access")) return back("invalid_scope", `Alleen de scope "${SCOPE}".`);
  const resource = params.resource ?? null;
  if (resource && !MCP_PATHS.some((p) => resource.replace(/\/+$/, "") === origin() + p)) return back("invalid_target", "Onbekende resource.");
  return {
    ok: true,
    req: { clientId, clientName: client.clientName || new URL(redirectUri).host, redirectUri, state: params.state ?? null, codeChallenge: params.code_challenge, scope: SCOPE, resource },
  };
}

/** Na "Toestaan": een eenmalige code van 10 minuten, en het adres waar de browser heen moet. */
export async function issueCode(user: CurrentUser, req: AuthorizeRequest): Promise<string> {
  if (!user.active) throw new AccessError();
  const code = random(32);
  await db.insert(oauthCodes).values({
    codeHash: sha256(code),
    clientId: req.clientId,
    userId: user.id,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
    scope: req.scope,
    resource: req.resource,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  // Opruimen: verlopen codes.
  await db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, new Date(Date.now() - CODE_TTL_MS)));
  const u = new URL(req.redirectUri);
  u.searchParams.set("code", code);
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", origin());
  return u.toString();
}

export function denyRedirect(req: AuthorizeRequest): string {
  const u = new URL(req.redirectUri);
  u.searchParams.set("error", "access_denied");
  u.searchParams.set("error_description", "De gebruiker heeft geen toestemming gegeven.");
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", origin());
  return u.toString();
}

// --- Token-endpoint ------------------------------------------------------------------------

function pkceOk(verifier: string, challenge: string) {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

function tokenResponse(access: string, refresh: string) {
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_MS / 1000, refresh_token: refresh, scope: SCOPE };
}

export async function exchangeToken(form: URLSearchParams) {
  const grant = form.get("grant_type");
  const clientId = form.get("client_id") ?? "";
  if (grant === "authorization_code") {
    const code = form.get("code") ?? "";
    const row = code ? await db.query.oauthCodes.findFirst({ where: eq(oauthCodes.codeHash, sha256(code)) }) : undefined;
    if (!row || row.expiresAt < new Date()) throw new OAuthError("invalid_grant", "De code is ongeldig of verlopen.");
    if (row.usedAt) {
      // Een code die twee keer wordt ingewisseld, is mogelijk gestolen: de sleutels die ermee zijn gemaakt, gaan dicht.
      // Op de code zelf, niet op tijd: de klok van de database en die van de app lopen nooit precies gelijk.
      await db.update(oauthTokens).set({ revokedAt: new Date() }).where(eq(oauthTokens.codeHash, row.codeHash));
      throw new OAuthError("invalid_grant", "De code is al gebruikt.");
    }
    if (clientId && clientId !== row.clientId) throw new OAuthError("invalid_grant", "De code hoort bij een andere app.");
    if ((form.get("redirect_uri") ?? row.redirectUri) !== row.redirectUri) throw new OAuthError("invalid_grant", "redirect_uri klopt niet.");
    if (!pkceOk(form.get("code_verifier") ?? "", row.codeChallenge)) throw new OAuthError("invalid_grant", "PKCE-controle mislukt.");
    const claimed = await db.update(oauthCodes).set({ usedAt: new Date() }).where(and(eq(oauthCodes.codeHash, row.codeHash), isNull(oauthCodes.usedAt))).returning({ c: oauthCodes.codeHash });
    if (!claimed.length) throw new OAuthError("invalid_grant", "De code is al gebruikt.");
    const user = await db.query.users.findFirst({ where: eq(users.id, row.userId), columns: { active: true } });
    if (!user?.active) throw new OAuthError("invalid_grant", "Dit account staat uit.");
    const access = `hbo_${random(32)}`;
    const refresh = `hbr_${random(32)}`;
    await db.insert(oauthTokens).values({
      userId: row.userId,
      clientId: row.clientId,
      scope: row.scope,
      codeHash: row.codeHash,
      accessHash: sha256(access),
      accessExpiresAt: new Date(Date.now() + ACCESS_TTL_MS),
      refreshHash: sha256(refresh),
      refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });
    return tokenResponse(access, refresh);
  }
  if (grant === "refresh_token") {
    const refresh = form.get("refresh_token") ?? "";
    const row = refresh ? await db.query.oauthTokens.findFirst({ where: eq(oauthTokens.refreshHash, sha256(refresh)) }) : undefined;
    if (!row || row.revokedAt || row.refreshExpiresAt < new Date()) throw new OAuthError("invalid_grant", "De verversingssleutel is ongeldig of verlopen. Koppel opnieuw.");
    if (clientId && clientId !== row.clientId) throw new OAuthError("invalid_grant", "De sleutel hoort bij een andere app.");
    const user = await db.query.users.findFirst({ where: eq(users.id, row.userId), columns: { active: true } });
    if (!user?.active) throw new OAuthError("invalid_grant", "Dit account staat uit.");
    // Nieuwe sleutels in dezelfde koppeling; de oude verversingssleutel werkt daarna niet meer (rotatie).
    const access = `hbo_${random(32)}`;
    const next = `hbr_${random(32)}`;
    const updated = await db
      .update(oauthTokens)
      .set({ accessHash: sha256(access), accessExpiresAt: new Date(Date.now() + ACCESS_TTL_MS), refreshHash: sha256(next), refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS) })
      .where(and(eq(oauthTokens.id, row.id), eq(oauthTokens.refreshHash, row.refreshHash), isNull(oauthTokens.revokedAt)))
      .returning({ id: oauthTokens.id });
    if (!updated.length) throw new OAuthError("invalid_grant", "De verversingssleutel is net al gebruikt.");
    return tokenResponse(access, next);
  }
  throw new OAuthError("unsupported_grant_type", "Alleen authorization_code en refresh_token.");
}

/** De gebruiker bij een OAuth-toegangssleutel (hbo_…), of null. */
export async function userFromOAuthToken(token: string): Promise<CurrentUser | null> {
  const [row] = await db
    .select({ tokenId: oauthTokens.id, id: users.id, isAdmin: users.isAdmin, active: users.active, name: users.name, email: users.email })
    .from(oauthTokens)
    .innerJoin(users, eq(users.id, oauthTokens.userId))
    .where(and(eq(oauthTokens.accessHash, sha256(token)), isNull(oauthTokens.revokedAt), gt(oauthTokens.accessExpiresAt, new Date())))
    .limit(1);
  if (!row?.active) return null;
  await db
    .update(oauthTokens)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(oauthTokens.id, row.tokenId), or(isNull(oauthTokens.lastUsedAt), lt(oauthTokens.lastUsedAt, sql`now() - interval '1 minute'`))));
  const { tokenId: _t, ...user } = row;
  return user;
}

// --- Gekoppelde apps beheren ---------------------------------------------------------------

export async function listConnections(user: CurrentUser) {
  return db
    .select({ id: oauthTokens.id, clientName: oauthClients.clientName, createdAt: oauthTokens.createdAt, lastUsedAt: oauthTokens.lastUsedAt, refreshExpiresAt: oauthTokens.refreshExpiresAt })
    .from(oauthTokens)
    .leftJoin(oauthClients, eq(oauthClients.clientId, oauthTokens.clientId))
    .where(and(eq(oauthTokens.userId, user.id), isNull(oauthTokens.revokedAt), gt(oauthTokens.refreshExpiresAt, new Date())))
    .orderBy(desc(oauthTokens.createdAt));
}

export async function revokeConnection(user: CurrentUser, id: string) {
  await db.update(oauthTokens).set({ revokedAt: new Date() }).where(and(eq(oauthTokens.id, id), eq(oauthTokens.userId, user.id)));
}

// --- Metadata ------------------------------------------------------------------------------

export function authorizationServerMetadata() {
  const o = origin();
  return {
    issuer: o,
    authorization_endpoint: `${o}/oauth/authorize`,
    token_endpoint: `${o}/oauth/token`,
    registration_endpoint: `${o}/oauth/register`,
    revocation_endpoint: `${o}/oauth/revoke`,
    scopes_supported: [SCOPE],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${o}/instellingen/api`,
  };
}

export function protectedResourceMetadata(path: (typeof MCP_PATHS)[number]) {
  const o = origin();
  return {
    resource: `${o}${path}`,
    authorization_servers: [o],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Homebase",
    resource_documentation: `${o}/instellingen/api`,
  };
}

/** Intrekken (RFC 7009): een toegangs- of verversingssleutel sluit de hele koppeling. Altijd 200. */
export async function revokeToken(token: string) {
  if (!token) return;
  const h = sha256(token);
  await db.update(oauthTokens).set({ revokedAt: new Date() }).where(or(eq(oauthTokens.accessHash, h), eq(oauthTokens.refreshHash, h)));
}
