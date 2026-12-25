import { describe, expect, it } from "vitest";
import * as dbModel from "@/lib/db-model";
import {
  addDays,
  applyView,
  calendarItems,
  cleanValue,
  defaultsFromView,
  groupRows,
  matches,
  valueForGroup,
  weekStart,
  withDefaults,
  type Row,
} from "../src/lib/db-model";
import { makeDbSchema } from "../src/lib/db-templates";

const ctx = { today: "2026-11-26", me: "fay" };
const schema = makeDbSchema("taken");
const [datum, status, tags, wie] = schema.properties;
const opt = (name: string) => status.options!.find((o) => o.name === name)!.id;

function row(title: string, props: Row["props"]): Row {
  return { id: title, title, props, createdAt: "", updatedAt: "" };
}

describe("datums", () => {
  it("telt dagen over maandgrenzen heen", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });
  it("vindt de maandag van de week", () => {
    expect(weekStart("2026-11-26")).toBe("2026-11-23"); // donderdag → maandag
    expect(weekStart("2026-11-29")).toBe("2026-11-23"); // zondag hoort bij dezelfde week
  });
});

describe("cleanValue", () => {
  it("houdt alleen bestaande keuzes over", () => {
    expect(cleanValue(status, opt("Vastgelopen"))).toBe(opt("Vastgelopen"));
    expect(cleanValue(status, "bestaat-niet")).toBeNull();
  });
  it("controleert datums", () => {
    expect(cleanValue(datum, { start: "2026-12-03T10:00" })).toEqual({ start: "2026-12-03T10:00" });
    expect(cleanValue(datum, { start: "3 december" })).toBeNull();
  });
  it("maakt van lijsten unieke waarden", () => {
    expect(cleanValue(wie, ["fay", "fay", 3])).toEqual(["fay"]);
  });
});

describe("filters", () => {
  const rows = [
    row("Te laat", { [datum.id]: { start: "2026-11-20" }, [status.id]: opt("Niet gestart") }),
    row("Vandaag", { [datum.id]: { start: "2026-11-26T14:00" }, [status.id]: opt("In progress"), [wie.id]: ["fay"] }),
    row("Volgende week", { [datum.id]: { start: "2026-12-01" }, [status.id]: opt("Completed") }),
    row("Zonder datum", {}),
  ];
  const titles = (f: Parameters<typeof matches>[1]) => rows.filter((r) => matches(r, f, schema, ctx)).map((r) => r.title);

  it("vandaag, te laat, t/m vandaag en de komende 7 dagen", () => {
    expect(titles({ property: datum.id, op: "today" })).toEqual(["Vandaag"]);
    expect(titles({ property: datum.id, op: "overdue" })).toEqual(["Te laat"]);
    expect(titles({ property: datum.id, op: "onOrBeforeToday" })).toEqual(["Te laat", "Vandaag"]);
    expect(titles({ property: datum.id, op: "next7" })).toEqual(["Vandaag", "Volgende week"]);
  });
  it("niet klaar volgens de statusgroep", () => {
    expect(titles({ property: status.id, op: "notDone" })).toEqual(["Te laat", "Vandaag", "Zonder datum"]);
  });
  it("ben ik", () => {
    expect(titles({ property: wie.id, op: "isMe" })).toEqual(["Vandaag"]);
  });
  it("is een van / is geen van (OF binnen één filter)", () => {
    const v = [opt("Niet gestart"), opt("Completed")];
    expect(titles({ property: status.id, op: "isAnyOf", value: v })).toEqual(["Te laat", "Volgende week"]);
    expect(titles({ property: status.id, op: "isNoneOf", value: v })).toEqual(["Vandaag", "Zonder datum"]);
    // Nog niets gekozen: het filter doet niets.
    expect(titles({ property: status.id, op: "isAnyOf", value: [] })).toHaveLength(4);
  });
  it("valt in statusgroep", () => {
    expect(titles({ property: status.id, op: "inGroup", value: "doing" })).toEqual(["Vandaag"]);
    expect(titles({ property: status.id, op: "inGroup", value: "done" })).toEqual(["Volgende week"]);
  });
  it("tekst bevat, ongeacht hoofdletters", () => {
    expect(titles({ property: "title", op: "contains", value: "WEEK" })).toEqual(["Volgende week"]);
  });
});

describe("applyView", () => {
  it("sorteert op datum met lege waarden onderaan", () => {
    const rows = [row("b", { [datum.id]: { start: "2026-12-02" } }), row("leeg", {}), row("a", { [datum.id]: { start: "2026-11-01" } })];
    const view = { ...schema.views[1], sorts: [{ property: datum.id, dir: "asc" as const }] };
    expect(applyView(rows, view, schema, ctx).map((r) => r.title)).toEqual(["a", "b", "leeg"]);
  });
  it("sorteert een status op de volgorde van de keuzes", () => {
    const rows = [row("klaar", { [status.id]: opt("Completed") }), row("nieuw", { [status.id]: opt("Niet gestart") })];
    const view = { ...schema.views[1], sorts: [{ property: status.id, dir: "asc" as const }] };
    expect(applyView(rows, view, schema, ctx).map((r) => r.title)).toEqual(["nieuw", "klaar"]);
  });
});

it("verdeelt kalenderitems over zichtbare dagen, in dezelfde volgorde en inclusief de einddag", () => {
  const days = ["2026-12-18", "2026-12-21", "2026-12-22"];
  const rows = [
    row("enkel", { d: { start: "2026-12-21T11:30" } }),
    row("periode", { d: { start: "2026-12-16", end: "2026-12-21T20:00" } }),
    row("weekend", { d: { start: "2026-12-19", end: "2026-12-20" } }),
    row("geen", {}), row("later", { d: { start: "2026-12-24" } }),
  ];
  const { byDay, undated } = calendarItems(rows, "d", days);
  expect([...byDay.values()].map(list => list.map(r => r.title))).toEqual([["periode"], ["enkel", "periode"], []]);
  expect(undated).toBe(1);
});

describe("groeperen (bord)", () => {
  it("maakt een kolom per keuze plus een kolom zonder waarde", () => {
    const groups = groupRows([row("x", { [status.id]: opt("Vastgelopen") }), row("y", {})], status);
    expect(groups.map((g) => g.label)).toEqual(["Geen status", "Niet gestart", "In progress", "Vastgelopen", "Feedback afwachten", "Completed"]);
    expect(groups.find((g) => g.label === "Vastgelopen")!.rows.map((r) => r.title)).toEqual(["x"]);
    expect(groups[0].rows.map((r) => r.title)).toEqual(["y"]);
  });
  it("zet bij slepen de juiste waarde", () => {
    expect(valueForGroup(status, opt("Completed"), null)).toBe(opt("Completed"));
    expect(valueForGroup(status, "", opt("Completed"))).toBeNull();
    expect(valueForGroup(tags, "", ["a"])).toEqual([]);
  });
});

describe("standaardwaarden", () => {
  it("geeft een nieuwe rij de eerste te-doen-status", () => {
    expect(withDefaults(schema, {})[status.id]).toBe(opt("Niet gestart"));
  });
  it("neemt filters van de weergave over, zodat een nieuwe rij zichtbaar blijft", () => {
    const todo = makeDbSchema("todo");
    const vandaag = todo.views[0];
    const datumId = todo.properties.find((p) => p.type === "date")!.id;
    expect(defaultsFromView(vandaag, todo, ctx)[datumId]).toEqual({ start: "2026-11-26" });
  });
});

describe("sjablonen", () => {
  it("maakt elke keer nieuwe ids", () => {
    expect(makeDbSchema("todo").properties[0].id).not.toBe(makeDbSchema("todo").properties[0].id);
  });
});

describe("sorteren, datums en de komende 7 dagen (gebied 5, groep H)", () => {
  const { applyView: apply, cleanValue: clean, matches: match, validDate } = dbModel;
  const s = (properties: unknown[]) => ({ properties, views: [] }) as unknown as Parameters<typeof apply>[2];
  const view = (property: string, dir: "asc" | "desc" = "asc") => ({ id: "v", name: "v", type: "table" as const, filters: [], sorts: [{ property, dir }] });
  const r = (id: string, props: Row["props"]): Row => ({ id, title: id, props, createdAt: "", updatedAt: "" });
  const c = { today: "2026-12-02", me: "x" };

  it("op persoon: op naam, niet op het id; zonder iemand onderaan", () => {
    const sch = s([{ id: "wie", name: "Wie", type: "person" }]);
    const rows = [r("niemand", {}), r("zoe", { wie: ["aaa"] }), r("anna", { wie: ["zzz"] }), r("emile", { wie: ["mmm"] })];
    const people = { aaa: "Zoë", zzz: "anna", mmm: "Émile" };
    expect(apply(rows, view("wie"), sch, { ...c, people }).map((x) => x.id)).toEqual(["anna", "emile", "zoe", "niemand"]);
    expect(apply(rows, view("wie", "desc"), sch, { ...c, people }).map((x) => x.id)).toEqual(["zoe", "emile", "anna", "niemand"]);
  });

  it("sorteert gekoppelde titels met een tweede kolom, ook bij ontbrekende relaties en gewijzigde titels", () => {
    const sch = s([{ id: "rel", name: "Project", type: "relation", relation: { databaseId: "P" } }]);
    const rows = [r("weg", { rel: ["x"] }), r("item 2", { rel: ["a"] }), r("item 10", { rel: ["a"] }), r("b", { rel: ["b"] })];
    const linked = [{ id: "a", title: "Website" }, { id: "b", title: "Beurs" }];
    const context = { ...c, related: { P: { rows: linked } } };
    const v = { ...view("rel"), sorts: [...view("rel").sorts, ...view("title", "desc").sorts] };
    const ordered = () => apply(rows, v, sch, context).map((x) => x.id);
    expect(ordered()).toEqual(["b", "item 10", "item 2", "weg"]);
    linked[0].title = "Actie";
    expect(ordered()).toEqual(["item 10", "item 2", "b", "weg"]);
    expect(rows.map((x) => x.id)).toEqual(["weg", "item 2", "item 10", "b"]);
  });

  it("op meerkeuze en relatie: op de namen en titels", () => {
    const sch = s([
      { id: "tag", name: "Tags", type: "multiSelect", options: [{ id: "o1", name: "Zomer", color: "red" }, { id: "o2", name: "Actie", color: "blue" }] },
      { id: "rel", name: "Project", type: "relation", relation: { databaseId: "P" } },
    ]);
    const rows = [r("a", { tag: ["o1"], rel: ["p2"] }), r("b", { tag: ["o2"], rel: ["p1"] })];
    const related = { P: { rows: [{ id: "p1", title: "Website" }, { id: "p2", title: "Beurs" }] } };
    expect(apply(rows, view("tag"), sch, c).map((x) => x.id)).toEqual(["b", "a"]);
    expect(apply(rows, view("rel"), sch, { ...c, related }).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("op vinkje: nooit aangeraakt telt als niet aangevinkt", () => {
    const sch = s([{ id: "ok", name: "OK", type: "checkbox" }]);
    const rows = [r("leeg", {}), r("aan", { ok: true }), r("uit", { ok: false })];
    expect(apply(rows, view("ok", "desc"), sch, c).map((x) => x.id)).toEqual(["aan", "leeg", "uit"]);
    expect(apply(rows, view("ok"), sch, c).map((x) => x.id)).toEqual(["leeg", "uit", "aan"]);
  });

  it("een datum die niet bestaat wordt niet bewaard; een einde vóór het begin valt weg", () => {
    const d = { id: "d", name: "D", type: "date" } as Parameters<typeof clean>[0];
    expect(clean(d, { start: "2026-02-31" })).toBeNull();
    expect(clean(d, { start: "2026-12-03T25:00" })).toBeNull();
    expect(clean(d, { start: "2028-02-29" })).toEqual({ start: "2028-02-29" });
    expect(clean(d, { start: "2026-12-10", end: "2026-12-01" })).toEqual({ start: "2026-12-10" });
    expect(clean(d, { start: "2026-12-10T09:00", end: "2026-12-10T17:00" })).toEqual({ start: "2026-12-10T09:00", end: "2026-12-10T17:00" });
    expect([validDate("2027-02-29"), validDate("2026-04-31"), validDate("2026-12-31T23:59")]).toEqual([false, false, true]);
  });

  it("de komende 7 dagen: vandaag en de 6 dagen erna (zoals Volgende 7 dagen in Notities & taken)", () => {
    const sch = s([{ id: "d", name: "D", type: "date" }]);
    const f = { property: "d", op: "next7" as const };
    expect(match(r("x", { d: { start: "2026-12-08" } }), f, sch, c)).toBe(true);
    expect(match(r("x", { d: { start: "2026-12-09" } }), f, sch, c)).toBe(false);
  });

  it("API: een datum die niet bestaat geeft een duidelijke melding", async () => {
    const { resolveProps } = await import("@/lib/api/props");
    const sch = s([{ id: "d", name: "Deadline", type: "date" }]);
    expect(() => resolveProps(sch, { Deadline: "2026-02-31" }, [], {})).toThrow(/bestaande datum/);
    expect(() => resolveProps(sch, { Deadline: { start: "2026-12-10", end: "2026-12-01" } }, [], {})).toThrow(/vóór het begin/);
    expect(resolveProps(sch, { Deadline: "2026-12-10" }, [], {})).toEqual({ d: { start: "2026-12-10" } });
  });
});
