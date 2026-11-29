import { describe, expect, it } from "vitest";
import { controleer, geldigeState, nieuweState, onderteken, OngeldigTicket } from "@/lib/sso";

const GEHEIM = "x".repeat(40);
const NU = 1_800_000_000;

function payload(extra: Record<string, unknown> = {}) {
  return {
    v: 1,
    iss: "admin",
    aud: "homebase",
    jti: "jti-1",
    sub: "6F3C0000-0000-0000-0000-000000000001",
    email: " Liv@DutchToysGroup.com ",
    name: "Liv",
    role: "editor",
    state: "s".repeat(43),
    iat: NU,
    exp: NU + 120,
    ...extra,
  };
}

describe("SSO-ticket van admin", () => {
  it("accepteert een geldig ticket en normaliseert e-mail en id", () => {
    const t = controleer(GEHEIM, onderteken(GEHEIM, payload()), "s".repeat(43), NU + 10);
    expect(t).toMatchObject({
      jti: "jti-1",
      marketingId: "6f3c0000-0000-0000-0000-000000000001",
      email: "liv@dutchtoysgroup.com",
      naam: "Liv",
      rol: "editor",
    });
  });

  it.each([
    ["ander geheim", onderteken("y".repeat(40), payload()), "s".repeat(43), NU],
    ["andere audience", onderteken(GEHEIM, payload({ aud: "contracten" })), "s".repeat(43), NU],
    ["andere uitgever", onderteken(GEHEIM, payload({ iss: "marketing" })), "s".repeat(43), NU],
    ["verlopen", onderteken(GEHEIM, payload()), "s".repeat(43), NU + 121],
    ["uit de toekomst", onderteken(GEHEIM, payload({ iat: NU + 600 })), "s".repeat(43), NU],
    ["andere browser (state)", onderteken(GEHEIM, payload()), "t".repeat(43), NU],
    ["geen state-cookie", onderteken(GEHEIM, payload()), undefined, NU],
    ["zonder e-mail", onderteken(GEHEIM, payload({ email: "" })), "s".repeat(43), NU],
    ["verkeerde vorm", "abc", "s".repeat(43), NU],
  ])("weigert: %s", (_naam, ticket, state, nu) => {
    expect(() => controleer(GEHEIM, ticket as string, state as string | undefined, nu as number)).toThrow(OngeldigTicket);
  });

  it("weigert alles zonder (lang genoeg) geheim", () => {
    expect(() => controleer("kort", onderteken("kort", payload()), "s".repeat(43), NU)).toThrow(OngeldigTicket);
  });

  it("maakt states die admin accepteert", () => {
    expect(geldigeState(nieuweState())).toBe(true);
    expect(geldigeState("kort")).toBe(false);
  });
});
