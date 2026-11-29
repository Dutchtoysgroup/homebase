import { beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { upsertUserFromLogin, setUserActiveForTest, type CurrentUser } from "./oauth-helpers";
import {
  allowedRedirect,
  checkAuthorize,
  exchangeToken,
  issueCode,
  listConnections,
  OAuthError,
  registerClient,
  revokeConnection,
  revokeToken,
  userFromOAuthToken,
} from "@/lib/oauth";
import { userFromBearer } from "@/lib/api/tokens";

const ORIGIN = "https://homebase.dashboard-exit.com";
process.env.AUTH_URL = ORIGIN;
let liv: CurrentUser;
const stamp = Date.now();

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `oauth-${stamp}@test.local`, name: "Liv OAuth" });
  liv = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

async function flow(redirect = "https://claude.ai/api/mcp/auth_callback") {
  const client = await registerClient({ client_name: "Claude", redirect_uris: [redirect] });
  const { verifier, challenge } = pkce();
  const check = await checkAuthorize({
    client_id: client.client_id, redirect_uri: redirect, response_type: "code", code_challenge: challenge, code_challenge_method: "S256",
    state: "xyz", scope: "homebase", resource: `${ORIGIN}/mcp`,
  });
  if (!check.ok) throw new Error("autorisatie geweigerd");
  const back = new URL(await issueCode(liv, check.req));
  return { client, verifier, back, code: back.searchParams.get("code")! };
}

describe("OAuth voor de Claude-connector", () => {
  it("accepteert alleen veilige terugkeeradressen", () => {
    expect(allowedRedirect("https://claude.ai/api/mcp/auth_callback", null)).toBe(true);
    expect(allowedRedirect("http://localhost:6274/callback", null)).toBe(true);
    expect(allowedRedirect("http://evil.example/cb", null)).toBe(false);
    expect(allowedRedirect("javascript:alert(1)", null)).toBe(false);
    expect(allowedRedirect("http://localhost/cb", "web")).toBe(false);
    expect(allowedRedirect("https://claude.ai/cb#frag", null)).toBe(false);
    expect(allowedRedirect("claude://callback", "native")).toBe(true);
  });

  it("doorloopt de hele flow: registreren, toestemming, code met PKCE, sleutel, verversen", async () => {
    const { client, verifier, back, code } = await flow();
    expect(back.searchParams.get("state")).toBe("xyz");
    expect(back.searchParams.get("iss")).toBe(ORIGIN);

    const tokens = await exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: client.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback" }));
    expect(tokens.access_token).toMatch(/^hbo_/);
    expect((await userFromBearer(`Bearer ${tokens.access_token}`))?.id).toBe(liv.id);

    // Verversen geeft nieuwe sleutels; de oude verversingssleutel werkt daarna niet meer.
    const next = await exchangeToken(new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id }));
    expect(next.access_token).not.toBe(tokens.access_token);
    expect(await userFromOAuthToken(tokens.access_token.slice(0))).toBeNull();
    expect((await userFromOAuthToken(next.access_token))?.id).toBe(liv.id);
    await expect(exchangeToken(new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }))).rejects.toBeInstanceOf(OAuthError);

    expect((await listConnections(liv)).some((c) => c.clientName === "Claude")).toBe(true);
  });

  it("weigert een verkeerde PKCE-sleutel, een tweede inwisseling en een andere app", async () => {
    const a = await flow();
    await expect(exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code: a.code, code_verifier: pkce().verifier }))).rejects.toThrow(/PKCE/);
    const b = await flow();
    const ok = await exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code: b.code, code_verifier: b.verifier }));
    await expect(exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code: b.code, code_verifier: b.verifier }))).rejects.toThrow(/al gebruikt/);
    // Wie een code twee keer probeert, sluit de koppeling die ermee gemaakt is.
    expect(await userFromOAuthToken(ok.access_token)).toBeNull();
    const c = await flow();
    await expect(exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code: c.code, code_verifier: c.verifier, client_id: "hbc_ander" }))).rejects.toThrow(/andere app/);
  });

  it("stuurt een fout in client of terugkeeradres nooit naar dat adres", async () => {
    const client = await registerClient({ redirect_uris: ["https://claude.ai/cb"] });
    expect(await checkAuthorize({ client_id: "bestaat-niet", redirect_uri: "https://claude.ai/cb" })).toMatchObject({ ok: false, fatal: true });
    expect(await checkAuthorize({ client_id: client.client_id, redirect_uri: "https://evil.example/cb" })).toMatchObject({ ok: false, fatal: true });
    const noPkce = await checkAuthorize({ client_id: client.client_id, redirect_uri: "https://claude.ai/cb", response_type: "code", state: "s" });
    expect(noPkce.ok).toBe(false);
    if (!noPkce.ok && !noPkce.fatal) expect(noPkce.redirect).toMatch(/error=invalid_request.*state=s/);
    await expect(registerClient({ redirect_uris: ["http://evil.example/cb"] })).rejects.toBeInstanceOf(OAuthError);
  });

  it("trekt een koppeling in, ook via de sleutel zelf, en sluit uitgezette accounts buiten", async () => {
    const a = await flow();
    const t = await exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code: a.code, code_verifier: a.verifier }));
    const conn = (await listConnections(liv)).find((c) => c.clientName === "Claude");
    await revokeConnection(liv, conn!.id);
    expect(await userFromOAuthToken(t.access_token)).toBeNull();

    const b = await flow();
    const t2 = await exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code: b.code, code_verifier: b.verifier }));
    await revokeToken(t2.refresh_token);
    expect(await userFromOAuthToken(t2.access_token)).toBeNull();

    const c = await flow();
    const t3 = await exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code: c.code, code_verifier: c.verifier }));
    await setUserActiveForTest(liv.id, false);
    expect(await userFromOAuthToken(t3.access_token)).toBeNull();
    await setUserActiveForTest(liv.id, true);
  });
});
