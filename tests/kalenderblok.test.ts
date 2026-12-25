import { describe, expect, it } from "vitest";
import { allowedGroups, calendarDays, calendarEvents, dateColumns, personColor, personColors, defaultDateColumn, eventsOn, parseSources, type CalendarBoard } from "@/lib/calendar-block";
import type { DbSchema, Row } from "@/lib/db-model";

/** Plan 4.8: kalender over borden. */
const DB = "11111111-1111-4111-8111-111111111111";
const DB2 = "22222222-2222-4222-8222-222222222222";

const schema = {
  properties: [
    { id: "g", name: "Groep", type: "select", options: [{ id: "g1", name: "Deze week", color: "blue" }, { id: "g2", name: "Later", color: "green" }, { id: "ga", name: "Archief", color: "gray", archive: true }] },
    { id: "own", name: "Eigenaar", type: "person", level: "item" },
    { id: "st", name: "Status", type: "status", level: "item", options: [{ id: "s1", name: "In de maak", color: "orange", group: "doing" }] },
    { id: "lt", name: "Looptijd", type: "date", level: "item" },
    { id: "dl", name: "Deadline", type: "date", level: "item" },
    { id: "hi", name: "Hoofditem", type: "relation", relation: { databaseId: DB }, subitems: true },
    { id: "sown", name: "Eigenaar", type: "person", level: "subitem" },
    { id: "pub", name: "Publicatiedatum", type: "date", level: "subitem" },
  ],
  views: [],
  board: { groupProperty: "g", dueProperty: "dl" },
} as unknown as DbSchema;

const row = (id: string, title: string, props: Row["props"]): Row => ({ id, title, props, createdAt: "", updatedAt: "" });
const rows: Row[] = [
  row("a", "Nieuwsbrief", { g: "g1", own: ["u1"], st: "s1", dl: { start: "2026-12-08" }, lt: { start: "2026-12-01", end: "2026-12-10" } }),
  row("b", "Oud", { g: "ga", dl: { start: "2026-12-08" } }),
  row("c", "Zonder datum", { g: "g2" }),
  row("s", "Post LinkedIn", { hi: ["a"], sown: ["u2"], pub: { start: "2026-12-09T10:00" } }),
];
const board = (source: CalendarBoard["source"], extra: Partial<CalendarBoard> = {}): CalendarBoard => ({
  source,
  id: DB,
  title: "Campagnes",
  schema,
  rows,
  people: { u1: "Nikita", u2: "Sam" },
  canEdit: true,
  ...extra,
});

describe("kalenderblok: instellingen", () => {
  it("leest bronnen en laat kapotte weg", () => {
    expect(parseSources("")).toEqual([]);
    expect(parseSources("{kapot")).toEqual([]);
    expect(parseSources(JSON.stringify([{ databaseId: DB, groups: "top" }, { databaseId: "geen-uuid" }]))).toEqual([{ databaseId: DB, groups: "top" }]);
  });

  it("stelt de deadline van het bord voor, per niveau", () => {
    expect(defaultDateColumn(schema, false)?.id).toBe("dl");
    expect(defaultDateColumn(schema, true)?.id).toBe("pub");
    expect(dateColumns(schema, false).map((p) => p.id)).toEqual(["lt", "dl"]);
    expect(dateColumns(schema, true).map((p) => p.id)).toEqual(["pub"]);
  });

  it("groepen: alle zonder archief, de bovenste, of een eigen keuze", () => {
    expect([...allowedGroups(schema, undefined)!]).toEqual(["g1", "g2"]);
    expect([...allowedGroups(schema, "top")!]).toEqual(["g1"]);
    expect([...allowedGroups(schema, ["ga"])!]).toEqual(["ga"]);
  });
});

describe("kalenderblok: items", () => {
  it("items op hun deadline, subitems op hun eigen datum, archief niet", () => {
    const { events, undated } = calendarEvents([board({ databaseId: DB })], { colorBy: "board", label: "none" });
    expect(events.map((e) => [e.title, e.start, e.subitem])).toEqual([["Nieuwsbrief", "2026-12-08", false], ["Post LinkedIn", "2026-12-09", true]]);
    expect(events[1]!.time).toBe("10:00");
    expect(undated).toBe(1);
  });

  it("alleen de laagste subitems: een item met subitems toont alleen die subitems", () => {
    const { events } = calendarEvents([board({ databaseId: DB })], { colorBy: "board", label: "none", lowest: true });
    expect(events.map((e) => e.title)).toEqual(["Post LinkedIn"]);
    // Staan subitems uit, dan blijft het item gewoon staan.
    const off = calendarEvents([board({ databaseId: DB, subitemDateProperty: null })], { colorBy: "board", label: "none", lowest: true });
    expect(off.events.map((e) => e.title)).toEqual(["Nieuwsbrief"]);
  });

  it("een eindtijd op dezelfde dag komt mee", () => {
    const withEnd = rows.map((r) => (r.id === "s" ? { ...r, props: { ...r.props, pub: { start: "2026-12-09T10:00", end: "2026-12-09T11:30" } } } : r));
    const { events } = calendarEvents([board({ databaseId: DB }, { rows: withEnd })], { colorBy: "board", label: "none" });
    expect(events[1]).toMatchObject({ time: "10:00", endTime: "11:30" });
  });

  it("een andere datumkolom geeft een periode; subitems kunnen uit", () => {
    const { events } = calendarEvents([board({ databaseId: DB, dateProperty: "lt", subitemDateProperty: null })], { colorBy: "board", label: "none" });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ start: "2026-12-01", end: "2026-12-10" });
    expect(eventsOn(events, "2026-12-05")).toHaveLength(1);
    expect(eventsOn(events, "2026-12-11")).toHaveLength(0);
  });

  it("subitems volgen de groep van hun hoofditem", () => {
    const { events } = calendarEvents([board({ databaseId: DB, groups: ["g2"] })], { colorBy: "board", label: "none" });
    expect(events).toEqual([]);
  });

  it("kleur per persoon: de eigen eigenaar van het subitem komt overeen met de legenda (#57)", () => {
    const { events, legend } = calendarEvents([board({ databaseId: DB })], { colorBy: "person", label: "none" });
    expect(events[0]!.color).toBe(personColor("u1", Object.keys(board({ databaseId: DB }).people)));
    expect(events[1]!.color).not.toBe(events[0]!.color);
    expect(legend.map((l) => [l.label, l.color])).toEqual([["Nikita", events[0]!.color], ["Sam", events[1]!.color]]);
    const lowest = calendarEvents([board({ databaseId: DB })], { colorBy: "person", label: "owner", lowest: true });
    expect(lowest.legend).toEqual([{ key: "p:u2", label: "Sam", color: lowest.events[0]!.color }]);
  });

  it("kleur per persoon is uniek zolang het palet niet op is (#54)", () => {
    const ids = Array.from({ length: 16 }, (_, i) => `user-${i}-${"abcdefghijklmnop"[i]}`);
    const map = personColors(ids);
    expect(new Set(map.values()).size).toBe(16);
    // Dezelfde mensen in een andere volgorde: dezelfde verdeling.
    expect(personColors([...ids].reverse())).toEqual(map);
    // Met meer mensen dan kleuren delen er een paar, maar niemand valt weg.
    expect(personColors([...ids, "extra-1", "extra-2"]).size).toBe(18);
  });

  it("kleur per status en per bord, met legenda", () => {
    expect(calendarEvents([board({ databaseId: DB })], { colorBy: "status", label: "none" }).events[0]!.color).toBe("orange");
    const two = calendarEvents([board({ databaseId: DB }), board({ databaseId: DB2 }, { id: DB2, title: "Content" })], { colorBy: "board", label: "none" });
    expect(two.legend.map((l) => [l.label, l.color])).toEqual([["Campagnes", "blue"], ["Content", "green"]]);
  });

  it("label: eigenaar of hoofditem", () => {
    expect(calendarEvents([board({ databaseId: DB })], { colorBy: "board", label: "owner" }).events.map((e) => e.label)).toEqual(["Nikita", "Sam"]);
    expect(calendarEvents([board({ databaseId: DB })], { colorBy: "board", label: "parent" }).events.map((e) => e.label)).toEqual([undefined, "Nieuwsbrief"]);
  });

  it("slepen alleen met bewerkrecht", () => {
    expect(calendarEvents([board({ databaseId: DB })], { colorBy: "board", label: "none" }).events[0]!.moveProperty).toBe("dl");
    expect(calendarEvents([board({ databaseId: DB }, { canEdit: false })], { colorBy: "board", label: "none" }).events[0]!.moveProperty).toBeNull();
  });
});

describe("kalenderblok: dagen", () => {
  it("hele weken, maandag eerst, eventueel zonder weekend", () => {
    const dec = calendarDays("2026-12-15", "month", true);
    expect(dec[0]).toBe("2026-11-30");
    expect(dec.at(-1)).toBe("2027-01-03");
    expect(dec.length % 7).toBe(0);
    expect(calendarDays("2026-12-15", "week", false)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
  });
});
