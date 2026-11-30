import { beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { desktopLoginCodes } from "@/db/schema";
import { setUserActiveForTest, upsertUserFromLogin } from "./oauth-helpers";
import {
  DesktopLoginError,
  desktopVersion,
  issueDesktopCode,
  loopbackUrl,
  parseDesktopLogin,
  redeemDesktopCode,
  supportsBrowserLogin,
} from "@/lib/desktop-login";

const stamp = Date.now();
let userId: string;

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `desktop-${stamp}@test.local`, name: "Dex Desktop" });
  userId = u.id;
});

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("Inloggen in de desktop-app via de browser", () => {
  it("wisselt een code met de juiste verifier in voor de gebruiker", async () => {
    const { verifier, challenge } = pkce();
    const code = await issueDesktopCode(userId, challenge);
    const user = await redeemDesktopCode(code, verifier);
    expect(user.id).toBe(userId);
    expect(user.email).toBe(`desktop-${stamp}@test.local`);
  });

  it("een code werkt maar één keer", async () => {
    const { verifier, challenge } = pkce();
    const code = await issueDesktopCode(userId, challenge);
    await redeemDesktopCode(code, verifier);
    await expect(redeemDesktopCode(code, verifier)).rejects.toThrow(DesktopLoginError);
  });

  it("twee keer tegelijk inwisselen lukt maar één keer", async () => {
    const { verifier, challenge } = pkce();
    const code = await issueDesktopCode(userId, challenge);
    const r = await Promise.allSettled([redeemDesktopCode(code, verifier), redeemDesktopCode(code, verifier)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("een verlopen code wordt geweigerd", async () => {
    const { verifier, challenge } = pkce();
    const code = await issueDesktopCode(userId, challenge);
    await db.update(desktopLoginCodes).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(desktopLoginCodes.codeHash, sha(code)));
    await expect(redeemDesktopCode(code, verifier)).rejects.toThrow("verlopen");
  });

  it("een verkeerde verifier wordt geweigerd en verbruikt de code niet", async () => {
    const { verifier, challenge } = pkce();
    const code = await issueDesktopCode(userId, challenge);
    await expect(redeemDesktopCode(code, pkce().verifier)).rejects.toThrow("verifier");
    await expect(redeemDesktopCode(code, "")).rejects.toThrow("verifier");
    await expect(redeemDesktopCode(code, challenge)).rejects.toThrow("verifier"); // de challenge zelf is geen verifier
    expect((await redeemDesktopCode(code, verifier)).id).toBe(userId);
  });

  it("weigert onbekende codes en uitgezette accounts", async () => {
    await expect(redeemDesktopCode("bestaat-niet", pkce().verifier)).rejects.toThrow(DesktopLoginError);
    await expect(redeemDesktopCode("", pkce().verifier)).rejects.toThrow(DesktopLoginError);
    const u = await upsertUserFromLogin({ entraOid: null, email: `desktop-uit-${stamp}@test.local`, name: "Uit" });
    const { verifier, challenge } = pkce();
    const code = await issueDesktopCode(u.id, challenge);
    await setUserActiveForTest(u.id, false);
    await expect(redeemDesktopCode(code, verifier)).rejects.toThrow("uit");
  });

  it("slaat alleen een hash van de code op", async () => {
    const { challenge } = pkce();
    const code = await issueDesktopCode(userId, challenge);
    expect(await db.query.desktopLoginCodes.findFirst({ where: eq(desktopLoginCodes.codeHash, code) })).toBeUndefined();
    expect(await db.query.desktopLoginCodes.findFirst({ where: eq(desktopLoginCodes.codeHash, sha(code)) })).toBeTruthy();
  });

  it("controleert de parameters van /desktop/login en stuurt alleen naar 127.0.0.1", () => {
    const { challenge } = pkce();
    const ok = parseDesktopLogin(new URLSearchParams({ poort: "53211", state: "a".repeat(32), challenge }));
    expect(ok).toEqual({ poort: 53211, state: "a".repeat(32), challenge });
    expect(loopbackUrl(ok!, "abc")).toBe(`http://127.0.0.1:53211/homebase-login?code=abc&state=${"a".repeat(32)}`);
    expect(parseDesktopLogin(new URLSearchParams({ poort: "80", state: "a".repeat(32), challenge }))).toBeNull();
    expect(parseDesktopLogin(new URLSearchParams({ poort: "99999", state: "a".repeat(32), challenge }))).toBeNull();
    expect(parseDesktopLogin(new URLSearchParams({ poort: "5000@evil.example", state: "a".repeat(32), challenge }))).toBeNull();
    expect(parseDesktopLogin(new URLSearchParams({ poort: "53211", state: "kort", challenge }))).toBeNull();
    expect(parseDesktopLogin(new URLSearchParams({ poort: "53211", state: "a".repeat(32), challenge: "plain" }))).toBeNull();
  });

  it("herkent welke apps via de browser kunnen inloggen", () => {
    expect(desktopVersion("Mozilla/5.0 Chrome/140 HomebaseDesktop/1.5.0 (darwin)")).toBe("1.5.0");
    expect(desktopVersion("Mozilla/5.0 Safari")).toBeNull();
    expect(supportsBrowserLogin("1.5.0")).toBe(true);
    expect(supportsBrowserLogin("1.4.9")).toBe(false);
    expect(supportsBrowserLogin("1.10.2")).toBe(true);
    expect(supportsBrowserLogin("2.0.0")).toBe(true);
    expect(supportsBrowserLogin("1.3.9")).toBe(false);
    expect(supportsBrowserLogin(null)).toBe(false);
  });
});
