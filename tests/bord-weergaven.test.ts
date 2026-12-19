import { describe, expect, it } from "vitest";
import { itemNameOf, moveGroup } from "@/lib/board-model";
import { boardTabs, deferredTables, draftDiffers, groupCounts, newBoardView, nextHeaderSort, pickTab, regroupOptions, sortDir, withDraft } from "@/components/board/board-model";
import { sortedSubitems, type Row, type DbSchema, type View } from "@/lib/db-model";
import { dbSchemaSchema } from "@/lib/db-validation";

/** Plan 2.1: opgeslagen weergaven per bord en de werkbalk. */
const props = [
  { id: "g", name: "Groep", type: "select", options: [{ id: "x", name: "Deze week", color: "blue" }] },
  { id: "s", name: "Status", type: "status", options: [] },
  { id: "p", name: "Prioriteit", type: "select", options: [] },
  { id: "d", name: "Deadline", type: "date" },
  { id: "n", name: "Notitie", type: "text" },
];
const valid = (v: View) => dbSchemaSchema.parse({ properties: props, views: [v] }).views[0]!;
const schema = (views: Partial<View>[] = []) =>
  ({ properties: props, views: views.map((v) => ({ filters: [], sorts: [], ...v })), board: { groupProperty: "g" } }) as unknown as DbSchema;

describe("tabbladen van een bord", () => {
  it("zonder eigen weergaven: Hoofdtabel, Mijn weergave, Tijdlijn en Formulier", () => {
    const tabs = boardTabs(schema());
    expect(tabs.map((t) => [t.key, t.label])).toEqual([["table", "Hoofdtabel"], ["mine", "Mijn weergave"], ["timeline", "Tijdlijn"], ["form", "Formulier"]]);
    expect(tabs.every((t) => !t.view)).toBe(true);
  });

  it("opgeslagen weergaven vervangen de ingebouwde en komen in hun volgorde", () => {
    const tabs = boardTabs(schema([{ id: "v1", name: "Alles", type: "table" }, { id: "v2", name: "", type: "board" }, { id: "v3", name: "Lijst", type: "list" as View["type"] }]));
    expect(tabs.map((t) => t.label)).toEqual(["Alles", "Mijn weergave", "Kanban", "Tijdlijn", "Formulier"]);
    expect(tabs[0]!.view?.id).toBe("v1");
    // Een oude link naar de hoofdtabel mag niet de gefilterde tabel Mijn weergave openen.
    expect(pickTab(tabs, "table").key).toBe("v1");
    expect(pickTab(tabs, "mine").key).toBe("mine");
  });

  it("een opgeslagen Mijn weergave vervangt de ingebouwde", () => {
    const tabs = boardTabs(schema([{ id: "v1", name: "Alles", type: "table" }, { id: "v4", name: "Van mij", type: "table", mine: true }]));
    expect(tabs.map((t) => t.label)).toEqual(["Alles", "Van mij", "Tijdlijn", "Formulier"]);
    // Een gedeelde link ?weergave=mine opent dan die opgeslagen weergave.
    expect(pickTab(tabs, "mine").key).toBe("v4");
  });

  it("kiest op id, op oude ingebouwde naam, en anders het eerste", () => {
    const tabs = boardTabs(schema([{ id: "v2", name: "Bord", type: "board" }]));
    expect(pickTab(tabs, "v2").key).toBe("v2");
    expect(pickTab(tabs, "board").key).toBe("v2");
    expect(pickTab(tabs, "timeline").key).toBe("timeline");
    expect(pickTab(tabs, "weg").key).toBe("table");
    expect(pickTab(tabs, null).key).toBe("table");
  });
});

describe("nieuwe weergave", () => {
  it("krijgt een vrije naam en verstandige instellingen", () => {
    const s = schema([{ id: "v1", name: "Kanban", type: "board" }]);
    const kanban = newBoardView(s, "board");
    expect(kanban.name).toBe("Kanban 2");
    expect(kanban.groupBy).toBe("s");
    expect(newBoardView(s, "table").groupBy).toBe("g");
    expect(newBoardView(s, "calendar").type).toBe("calendar");
    expect(valid(kanban).groupBy).toBe("s");
  });
});

describe("werkbalk: eigen aanpassingen", () => {
  const view = { id: "v", name: "Hoofdtabel", type: "table", filters: [], sorts: [], groupBy: "g" } as View;

  it("legt jouw aanpassingen over de opgeslagen weergave", () => {
    expect(withDraft(view, undefined)).toBe(view);
    expect(withDraft(view, { hidden: ["n"] })).toMatchObject({ hidden: ["n"], groupBy: "g" });
  });

  it("ziet alleen echte verschillen", () => {
    expect(draftDiffers(view, undefined)).toBe(false);
    expect(draftDiffers(view, { hidden: [] })).toBe(false);
    expect(draftDiffers(view, { filters: [] })).toBe(false);
    expect(draftDiffers(view, { groupBy: "g" })).toBe(false);
    expect(draftDiffers(view, { hidden: ["n"] })).toBe(true);
    expect(draftDiffers(view, { groupBy: "s" })).toBe(true);
    expect(draftDiffers(view, { sorts: [{ property: "d", dir: "asc" }] })).toBe(true);
  });

  it("groeperen op kan op andere status- en keuzekolommen", () => {
    expect(regroupOptions(schema(), props as DbSchema["properties"]).map((p) => p.id)).toEqual(["s", "p"]);
  });

  it("de verborgen kolommen horen bij de weergave", () => {
    expect(valid({ ...view, hidden: ["n", "d"] }).hidden).toEqual(["n", "d"]);
  });
});

describe("eigen naam voor een item", () => {
  it("standaard item, anders de eigen naam met hoofdletter voor kopjes", () => {
    expect(itemNameOf({ board: { groupProperty: "g" } })).toEqual({ name: "item", cap: "Item", custom: false });
    expect(itemNameOf({ board: { groupProperty: "g", itemName: "campagne" } })).toEqual({ name: "campagne", cap: "Campagne", custom: true });
  });
});

describe("sorteren vanuit de kolomkop", () => {
  it("gaat van oplopend naar aflopend naar niet gesorteerd", () => {
    const a = nextHeaderSort([], "d");
    expect(a).toEqual([{ property: "d", dir: "asc" }]);
    const b = nextHeaderSort(a, "d");
    expect(b).toEqual([{ property: "d", dir: "desc" }]);
    expect(nextHeaderSort(b, "d")).toEqual([]);
  });

  it("vervangt de sortering als je een andere kolom aanklikt", () => {
    expect(nextHeaderSort([{ property: "d", dir: "desc" }, { property: "s", dir: "asc" }], "title")).toEqual([{ property: "title", dir: "asc" }]);
  });

  it("toont alleen de eerste sortering in de kop", () => {
    const sorts = [{ property: "d", dir: "asc" as const }, { property: "s", dir: "desc" as const }];
    expect(sortDir(sorts, "d")).toBe("asc");
    expect(sortDir(sorts, "s")).toBeNull();
  });

  it("werkt via de werkbalk: de sortering komt in het concept van de weergave", () => {
    const view = valid({ id: "v", name: "Tabel", type: "table", filters: [], sorts: [], groupBy: "g" });
    const draft = { sorts: nextHeaderSort(view.sorts, "d") };
    expect(withDraft(view, draft).sorts).toEqual([{ property: "d", dir: "asc" }]);
    expect(draftDiffers(view, draft)).toBe(true);
  });
});

describe("samenvatting boven een groep", () => {
  it("telt alleen open deadlines, sluit klaar en gestopt uit en houdt de verborgen datum buiten beeld", () => {
    const status = dbSchemaSchema.parse({
      properties: [{ id: "s", name: "Status", type: "status", options: [
        { id: "a", name: "Klaar", group: "done", color: "green" },
        { id: "b", name: "Gestopt", group: "closed", color: "gray" },
        { id: "c", name: "Bezig", group: "doing", color: "blue" },
      ] }],
      views: [valid({ id: "t", name: "Tabel", type: "table", filters: [], sorts: [] })],
    }).properties[0]!;
    const rows = ["a", "b", "c", null].map((s) => ({ props: { s, d: { start: "2026-03-01" } } }));
    rows.push({ props: { s: "c", d: { start: "2026-03-02" } } });
    expect(groupCounts(rows, status, "d", "2026-03-02")).toEqual({ open: 3, late: 2 });
    expect(groupCounts(rows, status, undefined, "2026-03-02")).toEqual({ open: 3, late: 0 });
  });
});

it("sorteert alleen binnen het hoofditem, ook bij aparte deadlinekolommen (#56)", () => {
  const s = schema([{ id: "v", type: "table", sorts: [{ property: "d", dir: "asc" }] }]);
  s.properties = [...s.properties.filter(p => p.id !== "d"),
    { id: "d", name: "Deadline", type: "date", level: "item" },
    { id: "sd", name: "Deadline", type: "date", level: "subitem" },
    { id: "pub", name: "Publicatie", type: "date", level: "subitem" }];
  const row = (id: string, parent?: string, start?: string): Row => ({
    id, title: id, props: { ...(parent && { ref: [parent] }), ...(start && { sd: { start } }) }, createdAt: "", updatedAt: "",
  });
  const rows = [row("a"), row("b"), row("1","a"), row("2","a","2026-03-04"), row("3","b","2026-02-01"), row("4","a","2026-02-28")];
  const sorted = sortedSubitems(rows, { type: "relation", name: "Hoofditem", id: "ref" }, s, s.views[0]!, { today: "", me: "" });
  expect(sorted.get("a")?.map(r => r.id)).toEqual(["4","2","1"]);
  expect(sorted.get("b")?.map(r => r.id)).toEqual(["3"]);
  rows[3]!.props.pub = { start: "2026-03-01" };
  rows[5]!.props.pub = { start: "2026-05-01" };
  const custom = dbSchemaSchema.parse({ ...s, views: [{ ...s.views[0], name: "Campagnes", sorts: [{ property: "d", dir: "asc", subitemProperty: "pub" }] }] });
  const view = custom.views[0]!;
  expect(sortedSubitems(rows, { type: "relation", name: "Hoofditem", id: "ref" }, custom, view, { today: "", me: "" }).get("a")?.map(r => r.id)).toEqual(["2","4","1"]);
  expect(nextHeaderSort(view.sorts, "d")[0]?.subitemProperty).toBe("pub");
});

it("verplaatst groepen in beide richtingen met vaste archief- en beschermde plekken (#60)", () => {
  const groups = ["a","b","c","d","e"].map(id => ({ id, name: id, color: "red" as const, archive: id === "b" }));
  const next = moveGroup(groups, "a", "e", ["c"]);
  expect(next.map(g => g.id)).toEqual(["d","b","c","e","a"]);
  expect(moveGroup(next, "a", "d", ["c"])).toEqual(groups);
  expect(moveGroup(groups, "b", "a")).toBe(groups);
  expect(moveGroup(groups, "c", "a", ["c"])).toBe(groups);
});

it("stelt kleine tabellen buiten beeld uit en houdt zoekresultaten en de eerste open groep bereikbaar", () => {
  const ids = Array.from({ length: 50 }, (_, i) => String(i));
  const rows = new Map(ids.map(id => [id, Array<Row>(20)]));
  expect([...deferredTables(ids, rows, new Set(), false)]).toEqual(ids.slice(1));
  expect([...deferredTables(ids, rows, new Set(["0"]), false)]).toEqual(ids.slice(2));
  rows.delete("0");
  expect([...deferredTables(ids, rows, new Set(["rg-1"]), true)]).toEqual(ids.slice(3));
  const found = deferredTables(ids, new Map([["49", Array<Row>(1)]]), new Set(), false);
  expect(found.has("48")).toBe(true);
  expect(found.has("49")).toBe(false);
});
