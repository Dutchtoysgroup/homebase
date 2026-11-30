import { describe, expect, it } from "vitest";
import { diffDays, dbSchemaSchema, shiftDate } from "@/lib/db-model";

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
