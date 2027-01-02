import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { GET } from "@/app/blood/route";

const state = vi.hoisted(() => ({ loggedIn: false, entra: true, appearance: "licht" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: state.appearance }) }) }));
vi.mock("@/auth", () => ({
  auth: async () => state.loggedIn ? { user: { id: "never-expose-this-user" } } : null,
  get entraEnabled() { return state.entra; },
}));

const hash = (data: string | Buffer) => "sha256-" + createHash("sha256").update(data).digest("base64");

it.each([
  { loggedIn: false, entra: true, appearance: "donker.blauw" },
  { loggedIn: false, entra: false, appearance: '"><script>alert(1)</script>' },
  { loggedIn: true, entra: true, appearance: "licht" },
])("serves only the requested, integrity-checked browser chrome ($loggedIn / $entra)", async (input) => {
  Object.assign(state, input);
  const response = await GET();
  const csp = response.headers.get("content-security-policy")!;
  const html = await response.text();
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(csp).toContain("frame-ancestors 'self'");
  expect(csp).not.toContain("'unsafe-inline'");
  expect(html).not.toContain("never-expose-this-user");
  expect(html).not.toContain("alert(1)");
  expect(html).not.toContain("/_next/");
  expect(html).toContain('data-thema="' + (input.loggedIn ? "licht" : input.entra ? "donker" : "systeem") + '"');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
  expect(css).toBeTruthy();
  expect(csp).toContain("style-src '" + hash(css!) + "'");
  const js = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
  expect(csp).toContain("script-src '" + hash(js) + "'");
  if (input.loggedIn) {
    expect(html).toContain('src="/mijn-werk"');
    expect(html).toContain('integrity="' + hash(readFileSync("public/blood/homebase.wasm")) + '"');
    expect(html).not.toContain("<form");
  } else {
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("homebase.wasm");
    expect(html).toContain('action="/login"');
    expect(html).toContain('name="next" value="/blood"');
    expect(js.includes("/api/auth/csrf")).toBe(input.entra);
  }
});
