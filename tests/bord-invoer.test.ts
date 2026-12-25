import { describe, expect, it } from "vitest";
import { bordOpties, invoerKolommen, metVast, standaardUitFilter, waardenUit } from "@/lib/bord-invoer";
import type { DbSchema, Row, View } from "@/lib/db-model";
import { parseLine } from "@/lib/invoer-model";

const schema: DbSchema = {
  properties: [
    { id: "groep", name: "Groep", type: "select", options: [{ id: "g1", name: "Deze week", color: "blue" }] },
    { id: "status", name: "Status", type: "status", options: [{ id: "s1", name: "Bezig", color: "blue" }] },
    { id: "wie", name: "Eigenaar", type: "person" },
    { id: "dag", name: "Deadline", type: "date" },
    { id: "subwie", name: "Wie", type: "person", level: "subitem" },
  ],
  views: [],
  board: { groupBy: "groep" },
} as unknown as DbSchema;
const personen = [{ id: "u1", name: "Sanne de Vries" }, { id: "u2", name: "Nikita Jansen" }];
const view = (extra: Partial<View> = {}): View => ({ id: "v", name: "Hoofdtabel", type: "table", filters: [], sorts: [], ...extra }) as View;
const ctx = { today: "2026-12-22", me: "u1", people: [] } as never;
const lees = (tekst: string, ro = new Set<string>()) => {
  const kolommen = invoerKolommen(schema, ro);
  const regel = parseLine(tekst, { vandaag: "2026-12-22" }, bordOpties(kolommen, personen));
  return { titel: regel.titel, props: waardenUit(regel, kolommen) };
};
const rij = (id: string): Row => ({ id, title: id, props: {} }) as Row;
const ids = (rijen: Row[]) => rijen.map((r) => r.id);

describe("een getypte regel op een bord", () => {
  it("vult de deadline en de persoon", () => {
    expect(lees("Banner checken morgen @Nikita")).toEqual({ titel: "Banner checken", props: { dag: { start: "2026-12-23" }, wie: ["u2"] } });
  });
  it("laat een gewone naam met rust", () => {
    expect(lees("Folder nieuwe serie !hoog")).toEqual({ titel: "Folder nieuwe serie !hoog", props: {} });
    expect(lees("Vraag @Onbekend")).toEqual({ titel: "Vraag @Onbekend", props: {} });
  });
  it("laat het woord staan als de kolom op slot is", () => {
    expect(lees("Banner morgen @Nikita", new Set(["dag", "wie"]))).toEqual({ titel: "Banner morgen @Nikita", props: {} });
  });
});

describe("een getypt subitem", () => {
  it("vult de kolommen van de subitems, niet die van de items", () => {
    const metSub = { ...schema, properties: [...schema.properties.map((p) => (p.level ? p : { ...p, level: "item" as const })), { id: "subdag", name: "Deadline", type: "date" as const, level: "subitem" as const }] };
    const kolommen = invoerKolommen(metSub, new Set(), true);
    const regel = parseLine("Foto's maken morgen @Nikita", { vandaag: "2026-12-22" }, bordOpties(kolommen, personen));
    expect(regel.titel).toBe("Foto's maken");
    expect(waardenUit(regel, kolommen)).toEqual({ subdag: { start: "2026-12-23" }, subwie: ["u2"] });
    expect(invoerKolommen(metSub).dag?.id).toBe("dag");
  });
});

describe("de standaard uit wat je ziet", () => {
  it("neemt de filters van de weergave over", () => {
    expect(standaardUitFilter(view({ filters: [{ id: "f", property: "status", op: "is", value: "s1" }] as never }), schema, ctx)).toEqual({ status: "s1" });
    expect(standaardUitFilter(view({ filters: [{ id: "f", property: "wie", op: "contains", value: "u2" }] as never }), schema, ctx)).toEqual({ wie: ["u2"] });
  });
  it("zet jou erbij in Mijn weergave, en wie je bij Persoon koos", () => {
    expect(standaardUitFilter(view({ mine: true }), schema, ctx)).toEqual({ wie: ["u1"] });
    expect(standaardUitFilter(view(), schema, ctx, { persoon: "u2" })).toEqual({ wie: ["u2"] });
    expect(standaardUitFilter(view({ mine: true }), schema, ctx, { persoon: "u2" })).toEqual({ wie: ["u1", "u2"] });
  });
  it("vult geen kolom die op slot staat", () => {
    expect(standaardUitFilter(view({ mine: true }), schema, ctx, { alleenLezen: new Set(["wie"]) })).toEqual({});
  });
});

describe("wat je net toevoegde blijft staan", () => {
  const alle = ["a", "b", "c", "d"].map(rij);
  it("doet niets zonder toevoegingen, en niets extra als het item in je filter past", () => {
    const passend = [alle[0]!, alle[1]!];
    expect(metVast(passend, alle, []).visible).toBe(passend);
    expect(metVast(passend, alle, [{ key: "b", boven: false }]).visible).toBe(passend);
  });
  it("zet een item buiten je filter onderaan en meldt het", () => {
    const uit = metVast([alle[0]!], alle, [{ key: "c", boven: false }, { key: "d", boven: false }]);
    expect(ids(uit.visible)).toEqual(["a", "c", "d"]);
    expect([...uit.buiten]).toEqual(["c", "d"]);
  });
  it("houdt een nieuw item bovenaan, ook bij sorteren; het laatste eerst", () => {
    expect(ids(metVast(alle, alle, [{ key: "c", boven: true }, { key: "d", boven: true }]).visible)).toEqual(["d", "c", "a", "b"]);
  });
  it("vergeet een item dat intussen weg is", () => {
    expect(ids(metVast([alle[0]!], alle, [{ key: "weg", boven: true }]).visible)).toEqual(["a"]);
  });
});
