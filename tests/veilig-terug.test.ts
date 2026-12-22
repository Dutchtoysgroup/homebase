import { describe, expect, it } from "vitest";
import { eenParam, veiligTerug } from "@/lib/veilig-terug";

describe("de weg terug na Snel vastleggen (BO-10)", () => {
  it("laat een pad binnen Homebase door, met zoekvraag en anker", () => {
    expect(veiligTerug("/p/0d5b4c1e-1111-4222-8333-944455556666?item=abc")).toBe("/p/0d5b4c1e-1111-4222-8333-944455556666?item=abc");
    expect(veiligTerug("/mijn-werk")).toBe("/mijn-werk");
    expect(veiligTerug("/instellingen#afwezig")).toBe("/instellingen#afwezig");
  });

  it("weigert een ander domein, ook verstopt achter stuurtekens of een backslash (open redirect)", () => {
    for (const kwaad of [
      "//evil.com",
      "/\t/evil.com",
      "/\n/evil.com",
      "/\r\n/evil.com",
      "/\\evil.com",
      "/\\/evil.com",
      "\t//evil.com",
      "https://evil.com",
      "javascript:alert(1)",
      "evil.com",
      "/%0a/evil.com".replace("%0a", "\n"),
      "/\u0000/evil.com",
      "/\u007f/evil.com",
      // Komt pas na het oplossen op "//evil.com" uit.
      "/.//evil.com",
      "/a/..//evil.com",
      "/%2e//evil.com",
    ]) {
      expect(veiligTerug(kwaad), JSON.stringify(kwaad)).toBeUndefined();
    }
  });

  it("geeft niets bij een lijst, iets anders dan tekst, een leeg pad of het vastleggen zelf", () => {
    expect(veiligTerug(["/a", "/b"])).toBeUndefined();
    expect(veiligTerug(undefined)).toBeUndefined();
    expect(veiligTerug(42)).toBeUndefined();
    expect(veiligTerug("")).toBeUndefined();
    expect(veiligTerug("/vastleggen?venster=1")).toBeUndefined();
    expect(veiligTerug("/" + "a".repeat(3000))).toBeUndefined();
    // Een gecodeerde schuine streep blijft een pad op dit domein.
    expect(veiligTerug("/%2F%2Fevil.com")).toBe("/%2F%2Fevil.com");
  });

  it("neemt uit searchParams alleen één waarde", () => {
    expect(eenParam("x")).toBe("x");
    expect(eenParam(["x", "y"])).toBeUndefined();
    expect(eenParam(undefined)).toBeUndefined();
  });
});
