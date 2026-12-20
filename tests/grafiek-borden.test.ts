import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { boardChart } from "@/lib/charts";
import { setBoardRule } from "@/lib/boards";
import { statusChanges, statusChangesForBoards } from "@/lib/activity";
import { BY_BOARD, BY_STATUS_GROUP, boardsWithout, chartData, chartDataMulti, matchProperty, trendSeries, trendWeeks, type ChartSource } from "@/lib/chart-model";
import { liveBoardIds } from "@/lib/page-filter";
import type { DbSchema, Row } from "@/lib/db-model";

/** Plan 4.8 punt 2: grafieken over meer borden, en het verloop per week uit het activiteitenlog. */

const status = (id: string, opts: [string, string, "todo" | "doing" | "done"][]) => ({
  id,
  name: "Status",
  type: "status" as const,
  options: opts.map(([oid, name, group]) => ({ id: oid, name, color: "gray" as const, group })),
});
const schemaA = { properties: [status("sa", [["a1", "Te doen", "todo"], ["a2", "Bezig", "doing"], ["a3", "Klaar", "done"]]), { id: "ua", name: "Uren", type: "number" }], views: [] } as unknown as DbSchema;
const schemaB = { properties: [status("sb", [["b1", "Open", "todo"], ["b3", "Klaar", "done"]]), { id: "ub", name: "uren ", type: "number" }], views: [] } as unknown as DbSchema;
const schemaC = { properties: [{ id: "x", name: "Fase", type: "select", options: [] }], views: [] } as unknown as DbSchema;
const row = (id: string, props: Row["props"], createdAt = "2026-11-02T10:00:00Z"): Row => ({ id, title: id, props, createdAt, updatedAt: createdAt });

const A: ChartSource = { id: "A", title: "Campagnes", schema: schemaA, rows: [row("r1", { sa: "a1", ua: 2 }), row("r2", { sa: "a3", ua: 4 }), row("r3", { sa: "a2" })] };
const B: ChartSource = { id: "B", title: "Content", schema: schemaB, rows: [row("s1", { sb: "b1", ub: 6 }), row("s2", { sb: "b3" })] };
const C: ChartSource = { id: "C", title: "Notities", schema: schemaC, rows: [row("t1", {})] };

describe("grafiek over borden (puur)", () => {
  it("vindt hetzelfde veld op een ander bord op id of naam", () => {
    expect(matchProperty(schemaA.properties[1], schemaB)?.id).toBe("ub");
    expect(matchProperty(schemaA.properties[0], schemaB)?.id).toBe("sb");
    expect(matchProperty(schemaA.properties[0], schemaC)).toBeUndefined();
  });

  it("telt per keuze over borden heen, op naam, met stukjes per bord", () => {
    const { points, total } = chartDataMulti([A, B], { groupBy: "sa", metric: "count", onlyOpen: false });
    expect(total).toBe(5);
    const klaar = points.find((p) => p.label === "Klaar")!;
    expect(klaar.value).toBe(2);
    expect(klaar.parts).toEqual([1, 1]);
    expect(points.find((p) => p.label === "Open")!.parts).toEqual([0, 1]);
  });

  it("per bord, per statusgroep, alleen open, en som en gemiddelde over borden", () => {
    expect(chartDataMulti([A, B], { groupBy: BY_BOARD, metric: "count", onlyOpen: true }).points.map((p) => [p.label, p.value])).toEqual([["Campagnes", 2], ["Content", 1]]);
    expect(chartDataMulti([A, B], { groupBy: BY_STATUS_GROUP, metric: "count", onlyOpen: false }).points.map((p) => [p.label, p.value])).toEqual([["Te doen", 2], ["Bezig", 1], ["Klaar", 2]]);
    expect(chartDataMulti([A, B], { groupBy: "", metric: "sum:ua", onlyOpen: false }).total).toBe(12);
    expect(chartDataMulti([A, B], { groupBy: "", metric: "avg:ua", onlyOpen: false }).total).toBe(4);
  });

  it("een bord zonder het veld telt niet mee en wordt genoemd", () => {
    const cfg = { groupBy: "sa", metric: "count", onlyOpen: false };
    expect(chartDataMulti([A, C], cfg).total).toBe(3);
    expect(boardsWithout([A, B, C], cfg)).toEqual(["Notities"]);
  });

  it("telt bij statusgroepen alleen hoofditems en houdt nul en ontbrekende getallen uit elkaar", () => {
    const schema = {
      ...schemaA,
      properties: [
        { id: "parent", name: "Hoofditem", type: "relation", subitems: true, relation: { databaseId: A.id } },
        { ...status("sub", [["a1", "Klaar", "done"]]), level: "subitem" },
        ...schemaA.properties,
      ],
    } as DbSchema;
    const rows = [
      row("p", { sa: "a1", ua: 0 }), row("q", { sa: "a1", ua: 8 }), row("r", { sa: "a1" }),
      row("s", { sub: "a1", ua: 50, parent: ["p"] }), row("t", { ua: 1 }),
    ];
    const result = chartData(rows, schema, { groupBy: BY_STATUS_GROUP, metric: "avg:ua", onlyOpen: false });
    expect(result.total).toBe(3);
    expect(result.points.map((p) => [p.label, p.value])).toEqual([["Te doen", 4], ["Geen status", 1]]);
  });

  it("één bord werkt zoals voorheen", () => {
    const { points } = chartData(A.rows, schemaA, { groupBy: "sa", metric: "count", onlyOpen: false });
    expect(points.map((p) => [p.label, p.value])).toEqual([["Te doen", 1], ["Bezig", 1], ["Klaar", 1]]);
    expect(points[0].parts).toBeUndefined();
  });

  it("het verloop per week: nieuw, klaar en open uit de statuswijzigingen", () => {
    const today = "2026-12-02"; // woensdag
    expect(trendWeeks(3, today)).toEqual(["2026-11-16", "2026-11-23", "2026-11-30"]);
    const rows = [row("n1", { sa: "a3" }, "2026-11-17T09:00:00"), row("n2", { sa: "a1" }, "2026-11-24T09:00:00"), row("n3", { sa: "a1" }, "2026-12-01T09:00:00")];
    // n1 kwam op 25 november op klaar; n2 was even klaar en ging terug.
    const changes = {
      n1: [{ at: "2026-11-25T10:00:00", before: false, after: true }],
      n2: [
        { at: "2026-11-26T10:00:00", before: false, after: true },
        { at: "2026-12-01T10:00:00", before: true, after: false },
      ],
    };
    const src = [{ schema: schemaA, rows, changes }];
    expect(trendSeries(src, "created", 3, today).map((p) => p.value)).toEqual([1, 1, 1]);
    expect(trendSeries(src, "done", 3, today).map((p) => p.value)).toEqual([0, 2, 0]);
    // Eind week 1: n1 open. Eind week 2: n1 en n2 klaar. Nu: n2 en n3 open.
    expect(trendSeries(src, "open", 3, today).map((p) => p.value)).toEqual([1, 0, 2]);
    expect(trendSeries(src, "open", 3, today).at(-1)!.current).toBe(true);
  });

  it("gebruikt de laatste wijziging op zondag en stopt in de huidige week bij vandaag", () => {
    const changes = { a: [
      { at: "2026-11-29T11:00:00", before: true, after: false },
      { at: "2026-11-29T23:59:59", before: false, after: true },
      { at: "2026-11-30T00:00:00", before: true, after: false },
      { at: "2026-12-03T08:00:00", before: false, after: true },
    ] };
    const rows = [row("a", { sa: "a3" }), row("b", { sa: "a1" }, "2026-11-29T13:00:00")];
    expect(trendSeries([{ schema: schemaA, rows, changes }], "open", 3, "2026-12-02").map(p => p.value)).toEqual([0, 1, 2]);
  });

  it("de kopregel van de pagina kent ook de extra borden van een grafiek", () => {
    const blocks = [{ type: "chart", props: { databaseId: "a", boards: JSON.stringify(["b", "c"]) } }, { type: "chart", props: { databaseId: "b", boards: "kapot" } }];
    expect(liveBoardIds(blocks).ids).toEqual(["a", "b", "c"]);
  });
});

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `gb-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser;
beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
});

async function board(title: string) {
  const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title, template: "bord" })).id;
  const schema = (await getDatabase(ann, id)).schema as DbSchema;
  const st = schema.properties.find((p) => p.type === "status" && p.id !== schema.board?.groupProperty && p.level !== "subitem")!;
  return { id, st: st.id, klaar: st.options!.find((o) => o.group === "done")!.id };
}

describe("grafiek over borden (server)", () => {
  it("controleert de groep alleen waar nodig, ook bij meerdere ongefilterde borden", async () => {
    const sources = await Promise.all(["A", "B", "C"].map(board));
    const ids = sources.map(s => s.id);
    for (const id of ids) await sharePage(ann, id, bob.id, "read");
    const target = sources[2]!;
    const { schema } = await getDatabase(ann, target.id);
    const group = schema.properties.find(p => p.id === schema.board!.groupProperty)!;
    const [open, secret] = group.options!;
    for (const option of [open!, secret!]) {
      const row = await createRow(ann, target.id, { title: option.name, props: { [group.id]: option.id } });
      await updateRow(ann, row.id, { props: { [target.st]: target.klaar } });
    }
    await setBoardRule(ann, target.id, { targetType: "group", targetId: secret!.id, viewers: [ann.id], editors: null });
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const log = await statusChangesForBoards(bob, ids, since);
    expect(Object.keys(log[target.id]!)).toHaveLength(1);
    expect(await statusChangesForBoards(bob, [...ids].reverse(), since)).toEqual(log);
    expect(Object.keys((await statusChangesForBoards(ann, ids, since))[target.id]!)).toHaveLength(2);
  });

  it("rekent over twee borden met de rechten van wie vraagt, ook het verloop", async () => {
    const one = await board("Campagnes");
    const two = await board("Content");
    const a = await createRow(ann, one.id, { title: "Poster" });
    await createRow(ann, one.id, { title: "Banner" });
    const c = await createRow(ann, two.id, { title: "Video" });
    await updateRow(ann, a.id, { props: { [one.st]: one.klaar } });
    await updateRow(ann, c.id, { props: { [two.st]: two.klaar } });

    const perBoard = await boardChart(ann, { boardIds: [one.id, two.id], kind: "bar", groupBy: BY_BOARD });
    expect(perBoard.total).toBe(3);
    expect((perBoard as { points: { label: string; value: number }[] }).points.map((p) => [p.label, p.value])).toEqual([["Campagnes", 2], ["Content", 1]]);

    const groups = await boardChart(ann, { boardIds: [one.id, two.id], kind: "donut" });
    expect((groups as { points: { label: string; value: number }[] }).points.find((p) => p.label === "Klaar")?.value).toBe(2);

    const since = new Date(Date.now() - 86_400_000).toISOString();
    expect(Object.keys(await statusChanges(ann, one.id, since))).toEqual([a.id]);
    const done = await boardChart(ann, { boardIds: [one.id, two.id], kind: "trend", measure: "done", weeks: 8 });
    const weeks = (done as { weeks: { value: number }[] }).weeks;
    expect(weeks).toHaveLength(8);
    expect(weeks.at(-1)!.value).toBe(2);
    const open = await boardChart(ann, { boardIds: [one.id], kind: "trend", measure: "open", weeks: 8 });
    expect((open as { weeks: { value: number }[] }).weeks.at(-1)!.value).toBe(1);

    // Bob mag het tweede bord niet zien: dan geen grafiek en geen log.
    await expect(boardChart(bob, { boardIds: [two.id], kind: "number" })).rejects.toThrow();
    await expect(boardChart(bob, { boardIds: [one.id, two.id], kind: "number" })).rejects.toThrow();
    const reversed = await boardChart(ann, { boardIds: [two.id, one.id], kind: "bar", groupBy: BY_BOARD });
    expect(reversed.boards.map(b => b.id)).toEqual([two.id, one.id]);
    await expect(statusChanges(bob, two.id, since)).rejects.toThrow();
    await sharePage(ann, two.id, bob.id, "read");
    expect((await boardChart(bob, { boardIds: [two.id], kind: "number" })).total).toBe(1);
    const changes = await statusChangesForBoards(bob, [one.id, two.id], since);
    expect(Object.keys(changes)).toEqual([two.id]);
    expect(Object.keys(changes[two.id]!)).toEqual([c.id]);
    await setBoardRule(ann, two.id, { targetType: "column", targetId: two.st, viewers: [ann.id], editors: null });
    expect(await statusChangesForBoards(bob, [one.id, two.id], since)).toEqual({ [two.id]: {} });
    expect(Object.keys(await statusChangesForBoards(ann, [two.id, one.id], since)).sort()).toEqual([one.id, two.id].sort());
  });
});
