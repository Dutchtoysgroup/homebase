import { createHash } from "node:crypto";
import { NextRequest, type NextFetchEvent } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/login/licht/route";
import { lichteLogin } from "@/lib/licht-login";
import proxy from "@/proxy";

const state = vi.hoisted(() => ({ appearance: "" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: state.appearance }) }) }));

const hash = (data: string) => "sha256-" + createHash("sha256").update(data).digest("base64");
const env = { AUTH_MICROSOFT_ENTRA_ID_ID: "id", AUTH_MICROSOFT_ENTRA_ID_ISSUER: "https://issuer", NODE_ENV: "production" };
const browser = { "sec-fetch-dest": "document", accept: "text/html", "user-agent": "Mozilla/5.0 Chrome/140" };
const light = (path: string, headers: Record<string, string> = {}, extra: Record<string, string> = {}) =>
  lichteLogin(new URL("http://localhost" + path), new Headers({ ...browser, ...headers }), { ...env, ...extra });

describe("de vaste inlogpagina", () => {
  it.each([
    ["donker.blauw", 'data-thema="donker" data-kleur="blauw"'],
    ["", '<html lang="nl" >'],
    ['"><script>alert(1)</script>', '<html lang="nl" >'],
  ])("neemt alleen een geldig uiterlijk over (%s) en laat niets anders uitvoeren", async (appearance, expected) => {
    state.appearance = appearance;
    const response = await GET();
    const csp = response.headers.get("content-security-policy")!;
    const html = await response.text();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(html).toContain(expected);
    expect(html).not.toContain("alert(1)");
    expect(html).not.toContain("/_next/");
    expect(html).not.toMatch(/ style="/);
    expect(csp).not.toContain("unsafe");
    expect(csp).toContain(`style-src '${hash(html.match(/<style>([\s\S]*?)<\/style>/)![1]!)}'`);
    expect(csp).toContain(`script-src '${hash(html.match(/<script>([\s\S]*?)<\/script>/)![1]!)}'`);
  });

  it("toont dezelfde naam, tekst en knop als de gewone pagina", async () => {
    const html = await (await GET()).text();
    for (const text of ["<h1>Homebase</h1>", "van EXIT Toys", "Log in met je Microsoft-account van EXIT.", "Inloggen met Microsoft", "GO PLAY!"]) expect(html).toContain(text);
    expect(html).not.toMatch(/blood|bèta/i);
  });
});

describe("wanneer hij verschijnt", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("alleen in een gewone browser die niets anders nodig heeft", () => {
    expect(light("/login")).toBe(true);
    expect(light("/login?next=%2Fp%2F1")).toBe(true);
    expect(light("/notities")).toBe(false);
    expect(light("/login?fout=uitgezet")).toBe(false);
    expect(light("/login?error=AccessDenied")).toBe(false);
    expect(light("/login?gewoon=1")).toBe(false);
    expect(light("/login", { "sec-fetch-dest": "empty" })).toBe(false);
    expect(light("/login", { "user-agent": "Mozilla/5.0 HomebaseDesktop/1.79.2" })).toBe(false);
    expect(light("/login", { "user-agent": "Mozilla/5.0 HomebaseBlood/1.80.0 (darwin)" })).toBe(false);
  });

  it("niet zonder Microsoft, met de testlogin of zolang de oude route open is", () => {
    expect(light("/login", {}, { AUTH_MICROSOFT_ENTRA_ID_ID: "" })).toBe(false);
    expect(light("/login", {}, { AUTH_DEV_LOGIN: "true", NODE_ENV: "development" })).toBe(false);
    expect(light("/login", {}, { ADMIN_SSO_URL: "https://x", OUDE_LOGIN_TOT: "2999-01-01" })).toBe(false);
  });

  it("op hetzelfde adres, en niet als er al een sessie is", async () => {
    for (const [name, value] of Object.entries({ ...env, AUTH_DEV_LOGIN: "", ADMIN_SSO_URL: "" })) vi.stubEnv(name, value);
    const request = (cookie?: string) => new NextRequest("http://localhost/login?next=%2Fp%2F1", { headers: { ...browser, ...(cookie ? { cookie } : {}) } });
    const response = await proxy(request(), {} as NextFetchEvent);
    expect(new URL(response!.headers.get("x-middleware-rewrite")!).pathname).toBe("/login/licht");
    const known = await proxy(request("authjs.session-token=x"), {} as NextFetchEvent);
    expect(known?.headers.get("x-middleware-rewrite")).toBeNull();
  });
});
