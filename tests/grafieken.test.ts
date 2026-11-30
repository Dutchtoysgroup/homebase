import { describe, expect, it } from "vitest";
import { chartData, metricLabel } from "@/lib/chart-model";
import type { DbSchema, Row } from "@/lib/db-model";

const schema = {
  properties: [
    { id: "s", name: "Status", type: "status", options: [{ id: "todo", name: "Te doen", color: "gray", group: "todo" }, { id: "klaar", name: "Klaar", color: "green", group: "done" }] },
    { id: "p", name: "Uren", type: "number" },
    { id: "w", name: "Wie", type: "person" },
  ],
  views: [{ id: "v", name: "Tabel", type: "table", filters: [], sorts: [] }],
} as DbSchema;
const row = (id: string, s: string | null, p: number | null, w: string[] = []): Row => ({ id, title: id, props: { s, p, w }, createdAt: "", updatedAt: "" });
const rows = [row("a", "todo", 2, ["liv"]), row("b", "klaar", 3, ["liv"]), row("c", "todo", 5, ["sam"]), row("d", null, null)];

describe("grafieken", () => {
  it("telt per status, met lege groep alleen als die er is", () => {
    const { points, total } = chartData(rows, schema, { groupBy: "s", metric: "count", onlyOpen: false });
    expect(points.map((p) => [p.label, p.value])).toEqual([["Geen status", 1], ["Te doen", 2], ["Klaar", 1]]);
    expect(total).toBe(4);
  });

  it("telt getallen op per persoon, alleen open werk", () => {
    const { points, total } = chartData(rows, schema, { groupBy: "w", metric: "sum:p", onlyOpen: true }, { liv: "Liv", sam: "Sam" });
    expect(points.map((p) => [p.label, p.value])).toEqual([["Liv", 2], ["Sam", 5]]);
    expect(total).toBe(7);
  });

  it("één getal zonder groepering, en leesbare namen", () => {
    expect(chartData(rows, schema, { groupBy: "", metric: "avg:p", onlyOpen: false }).total).toBe(3.33);
    expect(metricLabel(schema, "sum:p")).toBe("Som van Uren");
  });
});
