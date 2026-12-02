import { beforeAll, describe, expect, it } from "vitest";
import { encode } from "next-auth/jwt";
import { NextRequest, type NextFetchEvent } from "next/server";
import { SESSION_MAX_AGE } from "@/lib/session-config";

// Sessiecookie over http (lokaal); op https heet hij __Secure-authjs.session-token.
const COOKIE = "authjs.session-token";
let proxy: typeof import("@/proxy").default;

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-geheim-voor-de-proxy-test-0123456789";
  proxy = (await import("@/proxy")).default;
});

const ev = {} as NextFetchEvent;

function verzoek(method: string, token?: string) {
  return new NextRequest("http://localhost:3000/notities", {
    method,
    headers: { host: "localhost:3000", "x-forwarded-proto": "http", ...(token ? { cookie: `${COOKIE}=${token}` } : {}) },
  });
}

describe("proxy: sessie verlengen", () => {
  it("zet bij een paginabezoek een verse cookie met de volle looptijd", async () => {
    const token = await encode({
      token: { uid: "gebruiker-1", email: "a@b.nl" },
      secret: process.env.AUTH_SECRET!,
      salt: COOKIE,
      maxAge: 60, // bijna verlopen
    });
    const res = await proxy(verzoek("GET", token), ev);
    const cookie = res?.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
    expect(cookie).toBeDefined();
    // Alleen de sessiecookie, geen csrf- of callback-cookies van NextAuth.
    expect(res!.headers.getSetCookie().every((c) => c.startsWith(`${COOKIE}=`))).toBe(true);
    const expires = new Date(/Expires=([^;]+)/i.exec(cookie!)![1]!).getTime();
    expect(expires).toBeGreaterThan(Date.now() + (SESSION_MAX_AGE - 60) * 1000);
  });

  it("doet niets zonder sessie", async () => {
    expect(await proxy(verzoek("GET"), ev)).toBeUndefined();
  });

  it("laat POST (serveracties, uitloggen) met rust", async () => {
    const res = await proxy(verzoek("POST", "x"), ev);
    expect(res).toBeUndefined();
  });
});
