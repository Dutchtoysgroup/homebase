import { describe, expect, it } from "vitest";
import { COMMANDOS, commando, metToets, toetsVan, toonToets, voorOverzicht, zoekToets, type CommandoScope } from "@/lib/commandos";
import { TOOLS } from "@/lib/api/tools";
import { ACTIE_SOORTEN } from "@/lib/scherm-acties";
import { t } from "@/lib/teksten";

const scopes = (...s: CommandoScope[]) => new Set<CommandoScope>(["overal", ...s]);

describe("commandoregister (F4)", () => {
  it("heeft unieke id's en voor elk label een tekst", () => {
    const ids = COMMANDOS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of COMMANDOS) expect(t(c.label)).toBeTruthy();
  });

  it("M2: elke kernactie heeft een toets of een Ctrl+K-regel, en een bestaande tool", () => {
    const tools = new Set(TOOLS.map((x) => x.name));
    for (const c of COMMANDOS.filter((x) => x.kern)) {
      expect(Boolean(c.toetsen?.length || c.palet || c.hier), c.id).toBe(true);
      if (c.tool) expect(tools.has(c.tool), `${c.id}: tool ${c.tool}`).toBe(true);
      else expect(c.tool, `${c.id} heeft geen tool (alleen navigeren mag null zijn)`).toBeNull();
    }
    for (const c of COMMANDOS) if (c.tool) expect(tools.has(c.tool), `${c.id}: tool ${c.tool}`).toBe(true);
  });

  it("M2: elke kernactie uit de visie staat in het register", () => {
    const KERN: Record<string, string> = {
      afvinken: "lijst.afhandelen", datum: "lijst.deadline", "datum op een bord": "item.deadline", status: "item.status", persoon: "item.persoon",
      "nieuw item": "lijst.nieuw", archiveren: "item.archief", openen: "lijst.openen", delen: "pagina.delen", later: "lijst.later",
      antwoorden: "lijst.antwoorden", "ga naar": "ga.mijn-werk", "ongedaan maken": "bewerk.ongedaan", vastleggen: "maak.vastleggen",
    };
    for (const [wat, id] of Object.entries(KERN)) expect(commando(id)?.kern, wat).toBe(true);
    // Wat het palet bij een item zelf maakt, bestaat daar ook echt.
    expect(COMMANDOS.filter((c) => c.hier === "item").map((c) => c.id.replace("item.", "")).sort()).toEqual([...ACTIE_SOORTEN].sort());
  });

  it("geeft binnen één scope geen toets aan twee commando's", () => {
    const alle: CommandoScope[] = ["overal", "lijst", "mijn-werk", "inbox", "notities", "bord", "pagina"];
    for (const s of alle) {
      const actief = s === "overal" ? scopes() : scopes(s, "lijst");
      const gezien = new Map<string, string>();
      for (const c of COMMANDOS.filter((x) => x.scopes.some((y) => actief.has(y)))) {
        for (const k of c.toetsen ?? []) {
          expect(gezien.get(k), `${s}: ${k} bij ${gezien.get(k)} en ${c.id}`).toBeUndefined();
          gezien.set(k, c.id);
        }
      }
    }
  });

  it("vindt reeksen: g wacht, g m gaat naar Mijn werk", () => {
    expect(zoekToets(["g"], scopes())).toEqual({ match: null, prefix: true });
    expect(zoekToets(["g", "m"], scopes()).match?.id).toBe("ga.mijn-werk");
    expect(zoekToets(["?"], scopes()).match?.id).toBe("hulp.toetsen");
  });

  it("lijsttoetsen werken alleen in hun scope", () => {
    expect(zoekToets(["j"], scopes()).match).toBeNull();
    expect(zoekToets(["j"], scopes("lijst")).match?.id).toBe("lijst.volgende");
    expect(zoekToets(["r"], scopes("lijst", "mijn-werk")).match).toBeNull();
    expect(zoekToets(["r"], scopes("lijst", "inbox")).match?.id).toBe("lijst.antwoorden");
    expect(zoekToets(["m"], scopes("lijst", "mijn-werk")).match?.id).toBe("lijst.mijnDag");
  });

  it("leest toetsaanslagen in de notatie van het register", () => {
    const k = (key: string, m: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, ...m });
    expect(toetsVan(k("J"), false)).toBe("j");
    expect(toetsVan(k("ArrowDown"), false)).toBe("arrowdown");
    expect(toetsVan(k("k", { ctrlKey: true }), false)).toBe("mod+k");
    expect(toetsVan(k("k", { metaKey: true }), true)).toBe("mod+k");
    expect(toetsVan(k("k", { ctrlKey: true }), true)).toBeNull();
    expect(toetsVan(k("j", { altKey: true }), false)).toBeNull();
    expect(toetsVan(k("Shift"), false)).toBeNull();
  });

  it("toont toetsen voor Mac en de rest", () => {
    expect(toonToets("g m", false)).toEqual(["G", "M"]);
    expect(toonToets("mod+k", true)).toEqual(["⌘", "K"]);
    expect(toonToets("mod+k", false)).toEqual(["Ctrl", "K"]);
    expect(toonToets(" ", false)).toEqual(["Spatie"]);
    expect(metToets("Afhandelen", "lijst.afhandelen", false)).toBe("Afhandelen (Spatie)");
    expect(metToets("Zoeken", "hulp.palet", true)).toBe("Zoeken (⌘K)");
  });

  it("het overzicht toont per scope wat werkt", () => {
    const leeg = voorOverzicht(scopes()).flatMap((g) => g.commandos.map((c) => c.id));
    expect(leeg).toContain("ga.mijn-werk");
    expect(leeg).not.toContain("lijst.volgende");
    const mw = voorOverzicht(scopes("lijst", "mijn-werk")).flatMap((g) => g.commandos.map((c) => c.id));
    expect(mw).toContain("lijst.deadline");
    expect(mw).not.toContain("lijst.antwoorden");
    expect(commando("ga.borden")?.href).toBe("/borden");
    // De gewone Inbox kent geen "later": dan staat L ook niet in het overzicht. Ga naar blijft altijd.
    const inbox = voorOverzicht(scopes("lijst", "inbox"), (id) => id === "lijst.antwoorden").flatMap((g) => g.commandos.map((c) => c.id));
    expect(inbox).toContain("lijst.antwoorden");
    expect(inbox).not.toContain("lijst.later");
    expect(inbox).toContain("ga.inbox");
  });
});
