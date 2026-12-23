import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { bordblokkenInDoc, FRAGMENT } from "@/lib/yjs-text";
import { bordblokken, filterPageRows, liveBoardIds, pageFilterActive, periodPreset, presetOf, rowMatchesPageFilter, EMPTY_PAGE_FILTER } from "@/lib/page-filter";
import type { DbSchema, Row } from "@/lib/db-model";

const schema: DbSchema = {
  properties: [
    { id: "own", name: "Eigenaar", type: "person" },
    { id: "note", name: "Notitie", type: "text" },
    { id: "due", name: "Deadline", type: "date" },
    { id: "par", name: "Hoofditem", type: "relation", relation: { databaseId: "db1" }, subitems: true },
  ],
  views: [],
} as unknown as DbSchema;

const row = (id: string, title: string, props: Row["props"]): Row => ({ id, title, props, createdAt: "", updatedAt: "" });
const rows = [
  row("a", "Lancering zomer", { own: ["u1"], due: { start: "2026-12-07" } }),
  row("b", "Nieuwsbrief", { own: ["u2"], note: "over de zomer", due: { start: "2026-11-01", end: "2026-12-02" } }),
  row("c", "Subitem van a", { own: ["u3"], par: ["a"] }),
  row("d", "Los", {}),
  row("e", "Subitem van d", { own: ["u2"], par: ["d"], due: { start: "2027-01-10" } }),
];

describe("kopregel van de pagina: gedeelde filters (4.8 punt 4)", () => {
  it("leeg filter laat alles staan", () => {
    expect(pageFilterActive(EMPTY_PAGE_FILTER)).toBe(false);
    expect(filterPageRows(rows, schema, "db1", EMPTY_PAGE_FILTER)).toBe(rows);
  });

  it("filtert op personen, en houdt hoofditem en subitems bij elkaar", () => {
    const f = { ...EMPTY_PAGE_FILTER, people: ["u2"] };
    // b voldoet zelf; e voldoet, dus zijn hoofditem d blijft staan.
    expect(filterPageRows(rows, schema, "db1", f).map((r) => r.id)).toEqual(["b", "d", "e"]);
    // u1: a voldoet, zijn subitem c gaat mee.
    expect(filterPageRows(rows, schema, "db1", { ...f, people: ["u1"] }).map((r) => r.id)).toEqual(["a", "c"]);
  });

  it("tekst zoekt in de naam en in tekstkolommen, zonder op hoofdletters te letten", () => {
    const f = { ...EMPTY_PAGE_FILTER, text: "ZOMER" };
    expect(rows.filter((r) => rowMatchesPageFilter(r, schema, f)).map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("een periode pakt datums en periodes die erin vallen of eroverheen lopen", () => {
    const f = { ...EMPTY_PAGE_FILTER, from: "2026-12-01", to: "2026-12-31" };
    expect(rows.filter((r) => rowMatchesPageFilter(r, schema, f)).map((r) => r.id)).toEqual(["a", "b"]);
    // Open einde.
    expect(rows.filter((r) => rowMatchesPageFilter(r, schema, { ...EMPTY_PAGE_FILTER, from: "2027-01-01" })).map((r) => r.id)).toEqual(["e"]);
  });

  it("vaste periodes rond vandaag", () => {
    expect(periodPreset("week", "2026-12-04")).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    expect(periodPreset("nextWeek", "2026-12-04")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(periodPreset("month", "2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodPreset("next30", "2026-12-04")).toEqual({ from: "2026-12-04", to: "2027-01-02" });
    expect(presetOf({ from: "2026-11-30", to: "2026-12-06" }, "2026-12-04")).toBe("week");
    expect(presetOf({ from: "2026-11-29", to: "" }, "2026-12-04")).toBe("custom");
    expect(presetOf({ from: "", to: "" }, "2026-12-04")).toBe("");
  });

  it("vindt de borden van de live blokken, ook in kolommen", () => {
    const blocks = [
      { type: "paragraph", props: {}, children: [] },
      { type: "database", props: { databaseId: "x" }, children: [] },
      {
        type: "columnList",
        props: {},
        children: [{ type: "column", props: {}, children: [{ type: "calendar", props: { sources: JSON.stringify([{ databaseId: "y" }, { databaseId: "x" }]) }, children: [] }] }],
      },
      { type: "chart", props: { databaseId: "z" }, children: [] },
      { type: "calendar", props: { sources: "kapot" }, children: [] },
    ];
    expect(liveBoardIds(blocks)).toEqual({ ids: ["x", "y", "z"], calendars: 2, live: 4 });
  });

  it("telt een notitieblok niet mee, en kent de borden die zelf op de pagina staan", () => {
    const blocks = [
      { type: "database", props: { databaseId: "notities", viewId: "v1" }, children: [] },
      { type: "chart", props: { databaseId: "grafiek" }, children: [] },
      { type: "columnList", props: {}, children: [{ type: "database", props: { databaseId: "bord", viewId: "" } }] },
    ];
    expect(liveBoardIds(blocks.slice(0, 1))).toEqual({ ids: [], calendars: 0, live: 0 });
    expect(liveBoardIds(blocks).ids).toEqual(["grafiek", "bord"]);
    expect(bordblokken(blocks)).toEqual(["notities", "bord"]);
    const doc = new Y.Doc();
    const blok = new Y.XmlElement("database");
    blok.setAttribute("databaseId", "11111111-1111-4111-8111-111111111111");
    const grafiek = new Y.XmlElement("chart");
    grafiek.setAttribute("databaseId", "22222222-2222-4222-8222-222222222222");
    doc.getXmlFragment(FRAGMENT).insert(0, [grafiek, blok]);
    expect(bordblokkenInDoc(Y.encodeStateAsUpdate(doc))).toEqual(["11111111-1111-4111-8111-111111111111"]);
    expect(bordblokkenInDoc(null)).toEqual([]);
  });
});
