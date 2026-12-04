import { describe, expect, it } from "vitest";
import { copyText, normRange, parseCellText, parseDateText, parseNumberText, parseTsv, toTsv } from "@/lib/grid-model";
import { withoutProperties, type DbSchema, type Property } from "@/lib/db-model";
import { mergeBoardSchema, NO_LIMITS } from "@/lib/board-model";

/** R20: plakken uit Excel, kopiëren en doortrekken (de pure kant). */

const status: Property = { id: "s", name: "Status", type: "status", options: [{ id: "o1", name: "Bezig", color: "orange", group: "doing" }, { id: "o2", name: "Klaar", color: "green", group: "done" }] } as Property;
const label: Property = { id: "l", name: "Label", type: "select", options: [{ id: "a", name: "Social", color: "blue" }] } as Property;
const tags: Property = { id: "t", name: "Tags", type: "multiSelect", options: [{ id: "a", name: "NL", color: "blue" }] } as Property;
const people = [{ id: "u1", name: "Ann de Vries", email: "ann@x.nl" }, { id: "u2", name: "Sven Bakker" }];
const prop = (type: Property["type"]): Property => ({ id: type, name: type, type }) as Property;

describe("spreadsheet", () => {
  it("leest een raster van het klembord, ook met tabs en regels in aanhalingstekens", () => {
    expect(parseTsv("a\tb\r\nc\td\r\n")).toEqual([["a", "b"], ["c", "d"]]);
    expect(parseTsv('"regel 1\nregel 2"\tx')).toEqual([["regel 1\nregel 2", "x"]]);
    expect(parseTsv("")).toEqual([]);
    expect(parseTsv(toTsv([["a\tb", 'zei "hoi"'], ["c", ""]]))).toEqual([["a\tb", 'zei "hoi"'], ["c", ""]]);
  });

  it("datums en getallen zoals ze in Nederland in Excel staan", () => {
    expect(parseDateText("3-12-2026")).toEqual({ start: "2026-12-03" });
    expect(parseDateText("03/12/26 14:30")).toEqual({ start: "2026-12-03T14:30" });
    expect(parseDateText("2026-12-03")).toEqual({ start: "2026-12-03" });
    expect(parseDateText("3 december 2026")).toEqual({ start: "2026-12-03" });
    expect(parseDateText("31-2-2026")).toBeNull();
    expect(parseNumberText("1.234,50")).toBe(1234.5);
    expect(parseNumberText("€ 12,50")).toBe(12.5);
    expect(parseNumberText("1,234.5")).toBe(1234.5);
    expect(parseNumberText("abc")).toBeNull();
  });

  it("tekst naar een waarde per soort veld", () => {
    expect(parseCellText(status, "klaar", people)).toEqual({ ok: true, value: "o2" });
    expect(parseCellText(status, "Onbekend", people)).toMatchObject({ ok: false });
    expect(parseCellText(label, "Print", people)).toEqual({ ok: true, value: null, newOptions: ["Print"] });
    expect(parseCellText(tags, "NL, BE", people)).toEqual({ ok: true, value: ["a"], newOptions: ["BE"] });
    expect(parseCellText(prop("person"), "Ann de Vries; sven", people)).toEqual({ ok: true, value: ["u1", "u2"] });
    expect(parseCellText(prop("person"), "Iemand", people)).toMatchObject({ ok: false });
    expect(parseCellText(prop("checkbox"), "ja", people)).toEqual({ ok: true, value: true });
    expect(parseCellText(prop("checkbox"), "", people)).toEqual({ ok: true, value: false });
    expect(parseCellText(prop("number"), "", people)).toEqual({ ok: true, value: null });
    expect(parseCellText(prop("formula"), "1", people)).toMatchObject({ ok: false });
    expect(parseCellText(prop("text"), "  hoi ", people)).toEqual({ ok: true, value: "hoi" });
  });

  it("kopiëren geeft tekst die terug te plakken is", () => {
    const names = { u1: "Ann de Vries" };
    expect(copyText(prop("date"), { start: "2026-12-03T09:00" }, names)).toBe("3-12-2026 09:00");
    expect(parseDateText(copyText(prop("date"), { start: "2026-12-03" }, names))).toEqual({ start: "2026-12-03" });
    expect(copyText(status, "o1", names)).toBe("Bezig");
    expect(copyText(prop("person"), ["u1"], names)).toBe("Ann de Vries");
    expect(copyText(prop("number"), 12.5, names)).toBe("12,5");
    expect(parseNumberText(copyText(prop("number"), 12.5, names))).toBe(12.5);
  });

  it("een selectie is een rechthoek, welke kant je ook op sleept", () => {
    expect(normRange({ r: 3, c: 1 }, { r: 1, c: 2 })).toEqual({ r1: 1, c1: 1, r2: 3, c2: 2 });
  });
});

describe("kolombreedtes", () => {
  const base = {
    properties: [{ id: "g", name: "Groep", type: "select", options: [{ id: "x", name: "X", color: "blue" }] }, { id: "d", name: "Deadline", type: "date" }],
    views: [],
    board: { groupProperty: "g", dueProperty: "d", widths: { title: 300, d: 120 } },
  } as unknown as DbSchema;

  it("bewaart breedtes en de deadlinekolom bij opslaan, maar de groepkolom niet", () => {
    const incoming = { ...base, board: { groupProperty: "anders", dueProperty: "d", widths: { title: 250 } } } as DbSchema;
    const merged = mergeBoardSchema(base, incoming, NO_LIMITS, new Set(), new Set());
    expect(merged.board).toEqual({ groupProperty: "g", dueProperty: "d", widths: { title: 250 } });
    // De deadline moet een datumkolom zijn.
    const wrong = { ...base, board: { groupProperty: "g", dueProperty: "g" } } as DbSchema;
    expect(mergeBoardSchema(base, wrong, NO_LIMITS, new Set(), new Set()).board).toEqual({ groupProperty: "g" });
    // Zonder bord in wat binnenkomt (oude aanroep): de breedtes blijven staan.
    const { board: _b, ...rest } = base;
    expect(mergeBoardSchema(base, rest as DbSchema, NO_LIMITS, new Set(), new Set()).board?.widths).toEqual({ title: 300, d: 120 });
  });

  it("een verwijderde kolom verdwijnt uit de breedtes, de rest van het bord blijft", () => {
    const next = withoutProperties(base, ["d"]);
    expect(next.board?.groupProperty).toBe("g");
    expect(next.board?.dueProperty).toBeUndefined();
    expect(next.board?.widths).toEqual({ title: 300 });
  });
});
