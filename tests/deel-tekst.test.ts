import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { gedeeldeTekst } from "@/lib/deel-tekst";

/** Delen met Homebase (MOB): de tekst staat klaar in Snel vastleggen. */
describe("gedeelde tekst", () => {
  it("titel, tekst en link onder elkaar, zonder herhaling", () => {
    expect(gedeeldeTekst({ title: "Trampolines 2027", text: "Goede reeks", url: "https://voorbeeld.nl/a" })).toBe("Trampolines 2027\nGoede reeks\nhttps://voorbeeld.nl/a");
    expect(gedeeldeTekst({ text: "Trampolines 2027 https://voorbeeld.nl/a", title: "Trampolines 2027", url: "https://voorbeeld.nl/a" })).toBe("Trampolines 2027 https://voorbeeld.nl/a");
    expect(gedeeldeTekst({ url: "https://voorbeeld.nl/a" })).toBe("https://voorbeeld.nl/a");
  });
  it("niets gedeeld, een lijst of alleen spaties: een leeg veld", () => {
    expect(gedeeldeTekst({})).toBeUndefined();
    expect(gedeeldeTekst({ text: "  ", title: ["a", "b"] })).toBeUndefined();
  });
  it("stuurtekens gaan eruit, regels blijven, en het is niet eindeloos", () => {
    expect(gedeeldeTekst({ text: "een\u0000\r\ntwee" })).toBe("een\ntwee");
    expect(gedeeldeTekst({ text: "x".repeat(20_000) })).toHaveLength(5000);
  });
  it("de manifest stuurt delen naar Snel vastleggen, met een gewone GET (dus zonder iets te bewaren)", () => {
    expect(manifest().share_target).toMatchObject({ action: "/vastleggen", method: "GET", params: { title: "title", text: "text", url: "url" } });
  });
});
