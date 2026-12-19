import { describe, expect, it } from "vitest";
import { dbSchemaSchema } from "@/lib/db-validation";
import { diffDays, shiftDate } from "@/lib/db-model";

describe("tijdlijn", () => {
  it("telt kalenderdagen, ook over de zomertijd heen", () => {
    expect(diffDays("2026-03-28", "2026-03-30")).toBe(2);
    expect(diffDays("2026-12-31", "2026-12-01")).toBe(-30);
    expect(diffDays("2026-10-24T09:00", "2026-10-26")).toBe(2);
  });

  it("verplaatst een balk met begin en eind, en houdt de tijd", () => {
    expect(shiftDate({ start: "2026-12-01", end: "2026-12-05" }, "move", 3)).toEqual({ start: "2026-12-04", end: "2026-12-08" });
    expect(shiftDate({ start: "2026-12-01T10:00" }, "move", -1)).toEqual({ start: "2026-11-30T10:00" });
  });

  it("rekt het eind op en maakt van één dag een periode", () => {
    expect(shiftDate({ start: "2026-12-01" }, "end", 2)).toEqual({ start: "2026-12-01", end: "2026-12-03" });
    expect(shiftDate({ start: "2026-12-01", end: "2026-12-03" }, "end", -2)).toEqual({ start: "2026-12-01" });
    // Eind vóór begin kan niet.
    expect(shiftDate({ start: "2026-12-01", end: "2026-12-03" }, "end", -9)).toEqual({ start: "2026-12-01" });
  });

  it("verschuift het begin, maar niet voorbij het eind", () => {
    expect(shiftDate({ start: "2026-12-01", end: "2026-12-05" }, "start", 2)).toEqual({ start: "2026-12-03", end: "2026-12-05" });
    expect(shiftDate({ start: "2026-12-01", end: "2026-12-05" }, "start", 10)).toEqual({ start: "2026-12-05", end: "2026-12-05" });
    expect(shiftDate({ start: "2026-12-03" }, "start", -2)).toEqual({ start: "2026-12-01", end: "2026-12-03" });
  });

  it("de weergave Tijdlijn met zoomniveau is een geldige weergave", () => {
    const schema = { properties: [{ id: "d", name: "Datum", type: "date" }], views: [{ id: "v", name: "Tijdlijn", type: "timeline", dateProperty: "d", timelineScale: "month" }] };
    expect(dbSchemaSchema.parse(schema).views[0]).toMatchObject({ type: "timeline", timelineScale: "month" });
  });
});

import { subitemProperty, subitemsOf, type DbSchema, type Row } from "@/lib/db-model";

describe("subitems", () => {
  const db = "00000000-0000-4000-8000-000000000001";
  const schema = {
    properties: [
      { id: "g", name: "Groep", type: "select" },
      { id: "h", name: "Hoofditem", type: "relation", relation: { databaseId: db }, subitems: true },
    ],
    views: [{ id: "v", name: "Tabel", type: "table", filters: [], sorts: [] }],
  } as DbSchema;
  const row = (id: string, parent?: string): Row => ({ id, title: id, props: parent ? { h: [parent] } : {}, createdAt: "", updatedAt: "" });

  it("vindt het koppelveld alleen als het naar de eigen database wijst", () => {
    expect(subitemProperty(schema, db)?.id).toBe("h");
    expect(subitemProperty(schema, "00000000-0000-4000-8000-000000000002")).toBeNull();
  });

  it("groepeert subitems onder hun hoofditem; zonder (bestaand) hoofditem is het een gewoon item", () => {
    const map = subitemsOf([row("a"), row("b", "a"), row("c", "a"), row("d", "weg"), row("e", "e")], subitemProperty(schema, db));
    expect(map.get("a")?.map((r) => r.id)).toEqual(["b", "c"]);
    expect([...map.keys()]).toEqual(["a"]);
  });
});

import { CALENDAR_DAYS, cascade, planItems, scheduleConflicts } from "@/lib/schedule-model";

describe("afhankelijkheden", () => {
  const plan = (rows: Row[]) => planItems(rows, {
    dateProp: { id: "d", name: "Datum", type: "date" },
    depProp: { id: "w", name: "Wacht op", type: "relation" },
    lagProp: null, milestoneProp: null, workdays: false,
  });
  const r = (id: string, start: string, end: string | null, deps: string[] = []): Row => ({
    id,
    title: id,
    props: { d: end ? { start, end } : { start }, w: deps },
    createdAt: "",
    updatedAt: "",
  });

  it("schuift wachtende items (en hun opvolgers) door, met behoud van duur", () => {
    const rows = [r("a", "2026-12-01", "2026-12-03"), r("b", "2026-12-04", "2026-12-05", ["a"]), r("c", "2026-12-06", null, ["b"]), r("x", "2026-12-20", null, ["a"])];
    const moved = cascade(plan(rows), CALENDAR_DAYS, "a", { start: "2026-12-01", end: "2026-12-07" });
    expect(Object.fromEntries(moved)).toEqual({
      b: { start: "2026-12-08", end: "2026-12-09" },
      c: { start: "2026-12-10", end: "2026-12-10" },
    });
  });

  it("volgt een rondje niet eindeloos en ziet conflicten", () => {
    const rows = [r("a", "2026-12-01", null, ["b"]), r("b", "2026-12-02", null, ["a"])];
    expect(cascade(plan(rows), CALENDAR_DAYS, "a", { start: "2026-12-05", end: "2026-12-05" }).size).toBe(1);
    const conflicts = plan([r("a", "2026-12-01", "2026-12-04"), r("b", "2026-12-03", null, ["a"])]);
    expect([...scheduleConflicts(conflicts, CALENDAR_DAYS)]).toEqual(["b"]);
  });
});
