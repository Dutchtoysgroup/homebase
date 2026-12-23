import { describe, expect, it } from "vitest";
import { achterToetsenbord } from "@/lib/toetsenbord";

describe("hoogte achter het toetsenbord (MOB-14)", () => {
  it("is wat er onder het zichtbare deel wegvalt", () => {
    expect(achterToetsenbord(800, { height: 480, offsetTop: 0, scale: 1 })).toBe(320);
    // Een iPhone schuift de pagina mee omhoog.
    expect(achterToetsenbord(800, { height: 480, offsetTop: 120, scale: 1 })).toBe(200);
  });

  it("telt een balk van de browser, inzoomen en een browser zonder visualViewport niet mee", () => {
    expect(achterToetsenbord(800, { height: 744, offsetTop: 0, scale: 1 })).toBe(0);
    expect(achterToetsenbord(800, { height: 400, offsetTop: 0, scale: 2 })).toBe(0);
    expect(achterToetsenbord(800, null)).toBe(0);
  });
});
