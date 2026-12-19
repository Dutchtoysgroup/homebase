import { describe, expect, it } from "vitest";
import {
  addWork,
  baselineVariance,
  cascade,
  criticalPath,
  isWorkday,
  moveTo,
  planItems,
  scheduleConflicts,
  scheduleSetup,
  spanLength,
  workDiff,
  type PlanItem,
  type WorkCalendar,
} from "@/lib/schedule-model";
import type { DbSchema, Row } from "@/lib/db-model";

/** Fase 2b: werkdagen, wachttijd, doorschuiven, kritiek pad en basislijn. December 2026: ma 7, vr 11, ma 14. */

const work: WorkCalendar = { workdays: true, closures: new Set(["2026-12-25", "2026-12-28"]) };
const cal: WorkCalendar = { workdays: false, closures: new Set() };
const item = (id: string, start: string, end: string, deps: string[] = [], lag = 0, milestone = false): PlanItem => ({ id, title: id, start, end, deps, lag, milestone });

describe("werkdagen", () => {
  it("weekend en sluitingsdagen tellen niet", () => {
    expect(isWorkday("2026-12-12", work)).toBe(false); // zaterdag
    expect(isWorkday("2026-12-25", work)).toBe(false); // gesloten
    expect(isWorkday("2026-12-12", cal)).toBe(true);
    expect(addWork("2026-12-11", 1, work)).toBe("2026-12-14"); // vrijdag + 1 = maandag
    expect(addWork("2026-12-12", 1, work)).toBe("2026-12-14"); // zaterdag + 1 = maandag
    expect(addWork("2026-12-24", 1, work)).toBe("2026-12-29"); // over kerst en de sluitingsdag heen
    expect(addWork("2026-12-14", -1, work)).toBe("2026-12-11");
    expect(spanLength("2026-12-07", "2026-12-18", work)).toBe(10);
    expect(workDiff("2026-12-11", "2026-12-16", work)).toBe(3);
    expect(workDiff("2026-12-16", "2026-12-11", work)).toBe(-3);
  });

  it("verplaatsen houdt de duur in werkdagen", () => {
    // ma t/m wo (3 werkdagen) naar donderdag: do, vr, ma.
    expect(moveTo({ start: "2026-12-07", end: "2026-12-09" }, "2026-12-10", work)).toEqual({ start: "2026-12-10", end: "2026-12-14" });
    // In kalenderdagen: do t/m za.
    expect(moveTo({ start: "2026-12-07", end: "2026-12-09" }, "2026-12-10", cal)).toEqual({ start: "2026-12-10", end: "2026-12-12" });
    // Een begin in het weekend schuift naar maandag.
    expect(moveTo({ start: "2026-12-07", end: "2026-12-07" }, "2026-12-12", work)).toEqual({ start: "2026-12-14", end: "2026-12-14" });
  });
});

describe("doorschuiven", () => {
  const items = [item("a", "2026-12-07", "2026-12-09"), item("b", "2026-12-10", "2026-12-11", ["a"]), item("c", "2026-12-14", "2026-12-15", ["b"], 2), item("los", "2026-12-07", "2026-12-08")];

  it("schuift de keten mee in werkdagen, met wachttijd", () => {
    const moved = cascade(items, work, "a", { start: "2026-12-07", end: "2026-12-11" });
    expect(moved.get("b")).toEqual({ start: "2026-12-14", end: "2026-12-15" });
    // c wacht 2 werkdagen na b: b eindigt di 15, dan do 17 en vr 18.
    expect(moved.get("c")).toEqual({ start: "2026-12-18", end: "2026-12-21" });
    expect(moved.has("los")).toBe(false);
  });

  it("trekt niets naar voren en laat wat al later begint staan", () => {
    expect(cascade(items, work, "a", { start: "2026-12-07", end: "2026-12-08" }).size).toBe(0);
  });

  it("negatieve wachttijd = overlap; rondjes stoppen", () => {
    const overlap = [item("a", "2026-12-07", "2026-12-11"), item("b", "2026-12-08", "2026-12-09", ["a"], -2)];
    expect(cascade(overlap, work, "a", { start: "2026-12-07", end: "2026-12-14" }).get("b")).toEqual({ start: "2026-12-11", end: "2026-12-14" });
    const loop = [item("a", "2026-12-07", "2026-12-08", ["b"]), item("b", "2026-12-09", "2026-12-10", ["a"])];
    expect(() => cascade(loop, work, "a", { start: "2026-12-07", end: "2026-12-10" })).not.toThrow();
  });

  it("ziet wat te vroeg begint, met wachttijd", () => {
    expect([...scheduleConflicts([item("a", "2026-12-07", "2026-12-09"), item("b", "2026-12-10", "2026-12-11", ["a"], 1)], work)]).toEqual(["b"]);
    expect(scheduleConflicts([item("a", "2026-12-07", "2026-12-09"), item("b", "2026-12-10", "2026-12-11", ["a"])], work).size).toBe(0);
  });
});

describe("kritieke pad", () => {
  it("verwerkt gedeelde voorgangers en houdt losse rondjes in het resultaat", () => {
    const items = [
      item("start", "2026-12-07", "2026-12-07"),
      item("a", "2026-12-08", "2026-12-08", ["start"]),
      item("b", "2026-12-08", "2026-12-09", ["start"]),
      item("x", "2026-12-07", "2026-12-07", ["y"]),
      item("y", "2026-12-07", "2026-12-07", ["x"]),
    ];
    const path = criticalPath(items, cal);
    expect(path.slack.size).toBe(items.length);
    expect(path.slack.get("a")).toBe(1);
    expect(path.edges.has("start>b")).toBe(true);
    expect([...cascade(items, cal, "start", { start: "2026-12-07", end: "2026-12-08" }).keys()]).toEqual(["a", "b"]);
  });

  it("de langste keten is kritiek, de rest heeft speling", () => {
    const items = [
      item("ontwerp", "2026-12-07", "2026-12-09"),
      item("prototype", "2026-12-10", "2026-12-16", ["ontwerp"]),
      item("test", "2026-12-17", "2026-12-18", ["prototype"]),
      item("handleiding", "2026-12-10", "2026-12-11", ["ontwerp"]),
      item("lancering", "2026-12-21", "2026-12-21", ["test", "handleiding"], 0, true),
    ];
    const cp = criticalPath(items, work);
    expect([...cp.critical].sort()).toEqual(["lancering", "ontwerp", "prototype", "test"]);
    expect(cp.slack.get("handleiding")).toBe(5); // vr 11 → kan tot vr 18
    expect(cp.edges.has("prototype>test")).toBe(true);
    expect(cp.edges.has("handleiding>lancering")).toBe(false);
    expect(cp.end).toBe("2026-12-21");
  });

  it("met wachttijd en in kalenderdagen", () => {
    const items = [item("a", "2026-12-07", "2026-12-08"), item("b", "2026-12-12", "2026-12-13", ["a"], 3), item("c", "2026-12-07", "2026-12-10")];
    const cp = criticalPath(items, cal);
    expect(cp.critical.has("a")).toBe(true);
    expect(cp.slack.get("c")).toBe(3);
  });
});

describe("basislijn en rijen", () => {
  it("afwijking in werkdagen", () => {
    expect(baselineVariance({ end: "2026-12-16" }, { end: "2026-12-11" }, work)).toBe(3);
    expect(baselineVariance({ end: "2026-12-16" }, undefined, work)).toBeNull();
  });

  it("leest datum, Wacht op, wachttijd en mijlpaal uit de rijen", () => {
    const schema = {
      properties: [
        { id: "d", name: "Periode", type: "date" },
        { id: "w", name: "Wacht op", type: "relation", relation: { databaseId: "db" }, dependsOn: true },
        { id: "l", name: "Wachttijd", type: "number" },
        { id: "m", name: "Mijlpaal", type: "checkbox" },
      ],
      views: [{ id: "v", name: "Tijdlijn", type: "timeline", dateProperty: "d", filters: [], sorts: [] }],
      schedule: { workdays: true, lagProperty: "l", milestoneProperty: "m" },
    } as unknown as DbSchema;
    const setup = scheduleSetup(schema, "db", "d")!;
    expect(setup.workdays).toBe(true);
    const row = (id: string, props: Record<string, unknown>) => ({ id, title: id, props }) as unknown as Row;
    const items = planItems(
      [row("a", { d: { start: "2026-12-07", end: "2026-12-08" } }), row("b", { d: { start: "2026-12-10" }, w: ["a", "zonder-datum"], l: 1, m: true }), row("zonder-datum", {})],
      setup,
    );
    expect(items).toEqual([
      { id: "a", title: "a", start: "2026-12-07", end: "2026-12-08", deps: [], lag: 0, milestone: false },
      { id: "b", title: "b", start: "2026-12-10", end: "2026-12-10", deps: ["a"], lag: 1, milestone: true },
    ]);
  });
});
