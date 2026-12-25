import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, pages } from "@/db/schema";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { readContent } from "@/lib/api/content";
import { TOOLS } from "@/lib/api/tools";
import { hubOnPage } from "@/lib/hubs";
import { CATEGORIEEN, SJABLOON_IDS, categorieVan, sjabloon, sjabloonBlokken, sjabloonTitel, voorgesteld, zoekSjablonen, type Sectie } from "@/lib/paginasjablonen";

/** Paginasjablonen per team (docs/ux-oplevering/sjablonen.md). */

const stamp = Date.now();
let fay: CurrentUser;
beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `sjab-fay-${stamp}@test.local`, name: "Fay" });
  fay = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});
const run = <T,>(name: string, input: unknown) => TOOLS.find((x) => x.name === name)!.run(fay, TOOLS.find((x) => x.name === name)!.input.parse(input) as never) as Promise<T>;

describe("regels voor de inhoud", () => {
  it.each(SJABLOON_IDS)("%s: klein, met uitleg en een ingevuld voorbeeld, en leesbaar op een telefoon", (id) => {
    const s = sjabloon(id);
    expect(s.uitleg.length).toBeGreaterThan(40);
    expect(s.uitleg.length).toBeLessThan(260);
    expect(s.kort.length).toBeLessThan(90);
    expect(s.secties.length).toBeGreaterThanOrEqual(3);
    expect(s.secties.length).toBeLessThanOrEqual(7);
    expect(new Set(s.secties.map((x) => x.kop)).size).toBe(s.secties.length);
    for (const x of s.secties as Sectie[]) {
      if ("vast" in x) expect(x.vast.length).toBeGreaterThan(1);
      else expect(x.voorbeeld.length).toBeGreaterThan(0);
      if (x.soort === "tabel") {
        expect(x.kolommen.length).toBeLessThanOrEqual(3);
        for (const r of x.voorbeeld) expect(r.length).toBe(x.kolommen.length);
      }
    }
    // Minstens een deel is ingevuld: geen leeg vel.
    expect(s.secties.some((x) => !("vast" in x))).toBe(true);
    // De repository is openbaar en de voorbeelden zijn verzonnen: geen adressen, links of bedrijfsnaam.
    expect(JSON.stringify(s)).not.toMatch(/@\w|https?:|exit|notion/i);
  });

  it("elk team heeft iets, en namen zijn uniek", () => {
    for (const c of CATEGORIEEN) expect(SJABLOON_IDS.some((id) => sjabloon(id).categorie === c)).toBe(true);
    expect(new Set(SJABLOON_IDS.map((id) => sjabloon(id).naam)).size).toBe(SJABLOON_IDS.length);
  });

  it("vult datum en maand in, in Nederlandse tijd", () => {
    const nacht = new Date("2026-12-31T23:30:00Z");
    expect(sjabloonTitel("notulen", nacht)).toBe("Notulen 1 januari");
    expect(sjabloonTitel("maandafsluiting", nacht)).toBe("Maandafsluiting januari 2027");
    for (const id of SJABLOON_IDS) expect(sjabloonTitel(id)).not.toMatch(/[{}]/);
  });

  it("de uitleg en het voorbeeld zijn elk één blok, dus zo weg te halen", () => {
    const [uitleg, voorbeeld, kop] = sjabloonBlokken("campagnebriefing");
    expect([uitleg!.type, voorbeeld!.type, kop!.type]).toEqual(["quote", "toggleListItem", "heading"]);
    expect((voorbeeld!.children as unknown[]).length).toBeGreaterThan(5);
  });
});

describe("zoeken en voorstellen", () => {
  it.each([
    ["klacht", "klachtenanalyse"], ["contract", "contractsamenvatting"], ["sop", "werkinstructie"], ["vergadering", "notulen"],
    ["onboarding", "inwerkplan"], ["prompt", "promptkaart"], ["budget", "budgetverschil"], ["seo", "contentbriefing"], ["storing", "storing"],
  ])("zoeken op %s geeft %s bovenaan", (q, id) => expect(zoekSjablonen(q)[0]).toBe(id));
  it("onzin geeft niets, niets geeft alles", () => {
    expect(zoekSjablonen("xqzv")).toEqual([]);
    expect(zoekSjablonen(" ")).toHaveLength(SJABLOON_IDS.length);
  });

  it.each([
    ["Marketing", "marketing"], ["Social Media Hub", "marketing"], ["B2C Webshops Paid", "verkoop"], ["B2C Marketplaces Ads", "verkoop"], ["CDP 2027", "automatisering"],
    ["Klantenservice", "klantenservice"], ["Customer Service", "klantenservice"], ["Finance", "finance"], ["Business Automation", "automatisering"],
    ["R&D", "product"], ["Quality Assurance", "product"], ["HR", "mensen"], ["Vrijdagborrel", null],
  ])("team %s hoort bij %s", (naam, c) => expect(categorieVan(naam)).toBe(c));

  it("eerst de titel, dan de plek, dan wat iedereen gebruikt", () => {
    expect(voorgesteld({ plek: ["Finance"] })).toEqual(["maandafsluiting", "budgetverschil", "investering", "notulen"]);
    expect(voorgesteld({ titel: "Weekstart", plek: ["Finance"] })[0]).toBe("notulen");
    expect(voorgesteld({ titel: "Contract heftruck", plek: ["Marketing"] })[0]).toBe("contractsamenvatting");
    // De pagina erboven zegt meer dan het team.
    expect(voorgesteld({ plek: ["Klantenservice", "Marketing"] })[0]).toBe("standaardantwoord");
    expect(voorgesteld({})).toEqual(["notulen", "projectplan", "werkinstructie", "idee"]);
  });
});

describe("API", () => {
  const blokken = async (id: string) => (await readContent(fay, id, "blocks")).blocks as { type: string; children: unknown[] }[];

  it("elk sjabloon komt heel op een pagina, met titel en icoon", async () => {
    for (const id of SJABLOON_IDS.filter((x) => !["notulen", "logboek", "contentplanning", "idee"].includes(x))) {
      const page = await run<{ id: string }>("create_page", { template: id });
      const [row] = await db.select().from(pages).where(eq(pages.id, page.id));
      expect(row).toMatchObject({ title: sjabloonTitel(id).trim(), icon: sjabloon(id).icoon });
      const b = await blokken(page.id);
      expect(b.map((x) => x.type)).toEqual(sjabloonBlokken(id).map((x) => x.type));
      expect(b[1]!.children.length).toBe((sjabloonBlokken(id)[1]!.children as unknown[]).length);
    }
  }, 60_000);

  it("notulen blijft het oude sjabloon tot Labs aan staat", async () => {
    const oud = await run<{ id: string }>("create_page", { template: "notulen" });
    expect((await blokken(oud.id))[0]!.type).toBe("paragraph");
    const value = { sjablonen: { fase: "testers", testers: [fay.id], uit: [] } };
    await db.insert(appSettings).values({ key: "labs", value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
    const nieuw = await run<{ id: string }>("create_page", { template: "notulen" });
    expect((await blokken(nieuw.id))[0]!.type).toBe("quote");
    await db.delete(appSettings).where(eq(appSettings.key, "labs"));
  });

  it("list_page_templates zoekt", async () => {
    const r = await run<{ id: string; headings: string[] }[]>("list_page_templates", { query: "klacht" });
    expect(r[0]).toMatchObject({ id: "klachtenanalyse", category: "Klantenservice" });
    expect(r[0]!.headings.length).toBeGreaterThan(2);
  });

  it("borden op een pagina die er al is", async () => {
    const page = await run<{ id: string }>("create_page", { title: "Leeg" });
    const r = await hubOnPage(fay, page.id, "campagne");
    const [b] = await db.select().from(pages).where(eq(pages.id, r.boards[0]!.id));
    expect(b).toMatchObject({ parentId: page.id, kind: "database" });
    expect(JSON.stringify(r.blocks)).toContain(r.boards[0]!.id);
  });
});
