import { describe, expect, it } from "vitest";
import { formatNumberValue, summarizeNumbers, timelineProgress, type DbSchema } from "@/lib/db-model";
import { relationChoices } from "@/lib/relation-picker-model";

/** 2.3: getallen met eenheid en samenvatting, de looptijd als balk, en de keuzelijst bij Bord koppelen. */

describe("getallen", () => {
  it("eenheid en notatie", () => {
    expect(formatNumberValue({ numberUnit: "stuks" }, 1200)).toBe("1.200 stuks");
    expect(formatNumberValue({ numberFormat: "percent", numberUnit: "stuks" }, 12)).toBe("12%");
    expect(formatNumberValue({}, 3.5)).toBe("3,5");
    for (const amount of [-1999.99, -0, 0, 3.125]) {
      expect(formatNumberValue({ numberFormat: "euro" }, amount))
        .toBe(amount.toLocaleString("nl-NL", { style: "currency", currency: "EUR" }));
    }
  });

  it("samenvatting over ingevulde cellen", () => {
    const v = [4, null, 2, "x", 9, 1];
    expect(summarizeNumbers(v)).toBe(16);
    expect(summarizeNumbers(v, "avg")).toBe(4);
    expect(summarizeNumbers(v, "median")).toBe(3);
    expect(summarizeNumbers(v, "min")).toBe(1);
    expect(summarizeNumbers(v, "max")).toBe(9);
    expect(summarizeNumbers(v, "count")).toBe(4);
    expect(summarizeNumbers(v, "none")).toBeNull();
    expect(summarizeNumbers([], "avg")).toBeNull();
    expect(summarizeNumbers([], "sum")).toBe(0);
  });
});

describe("looptijd", () => {
  it("loopt vol met de verstreken dagen", () => {
    expect(timelineProgress("2026-12-01", "2026-12-10", "2026-11-30")).toEqual({ pct: 0, days: 10 });
    expect(timelineProgress("2026-12-01", "2026-12-10", "2026-12-05")).toEqual({ pct: 50, days: 10 });
    expect(timelineProgress("2026-12-01", "2026-12-10", "2026-12-10")).toEqual({ pct: 100, days: 10 });
    expect(timelineProgress("2026-12-01T09:00", "2026-12-01", "2026-12-01").pct).toBe(100);
  });
});

describe("keuzelijst bij Bord koppelen", () => {
  const schema = {
    board: { groupProperty: "g" },
    properties: [
      { id: "g", name: "Groep", type: "select", options: [{ id: "g1", name: "Deze week", color: "blue" }, { id: "g2", name: "Later", color: "gray" }] },
      { id: "s", name: "Status", type: "status", options: [{ id: "s1", name: "Bezig", color: "orange", group: "doing" }] },
    ],
    views: [],
  } as unknown as DbSchema;
  const row = (id: string, title: string, g: string, s?: string) => ({ id, title, props: { g, ...(s ? { s } : {}) } }) as never;
  const rel = { id: "db", title: "Campagnes", schema, rows: [row("a", "Zomeractie", "g2"), row("b", "Banner zomer", "g1", "s1"), row("c", "Winter", "g1")] };

  it("gekoppeld bovenaan, de rest per groep in de volgorde van het bord, met status", () => {
    const r = relationChoices(rel, "", ["c"]);
    expect(r.selected.map((x) => x.title)).toEqual(["Winter"]);
    expect(r.groups.map((g) => g.name)).toEqual(["Deze week", "Later"]);
    expect(r.groups[0]!.items).toEqual([{ id: "b", title: "Banner zomer", status: { name: "Bezig", color: "orange" } }]);
  });

  it("zoeken: wat met het woord begint eerst", () => {
    const r = relationChoices(rel, "zomer", []);
    expect(r.groups.flatMap((g) => g.items.map((i) => i.title))).toEqual(["Zomeractie", "Banner zomer"]);
    expect(relationChoices(rel, "xyz", []).groups).toEqual([]);
  });
});
