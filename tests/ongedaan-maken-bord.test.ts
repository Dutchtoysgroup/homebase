import { describe, expect, it } from "vitest";
import {
  combineSteps,
  diffCells,
  forgetChange,
  MERGE_MS,
  mergeCells,
  previousNeighbour,
  pushStep,
  revertPatch,
  sameValue,
  takeStep,
  UNDO_LIMIT,
  type UndoOutcome,
  type UndoStep,
} from "@/lib/undo-model";

/** BO-2, BO-3, BO-4: één stapel per bord, de laatste stap eerst, samengestelde acties als één stap (de pure kant). */

const step = (id: string, extra: Partial<UndoStep> = {}): UndoStep => ({ id, label: id, run: async () => ({ restored: 1, skipped: 0 }), ...extra });
const row = (title: string, props: Record<string, unknown> = {}) => ({ title, props: props as never });

describe("ongedaan maken op het bord", () => {
  it("Ctrl+Z pakt altijd de laatste stap, ook als dat een celwijziging is (BO-2)", () => {
    // Item A verwijderd, daarna de status van B gewijzigd.
    let stack: UndoStep[] = [];
    stack = pushStep(stack, step("verwijder-A"), 1000);
    stack = pushStep(stack, step("status-B", { cells: [{ rowId: "B", before: { props: { s: "o1" } }, after: { props: { s: "o2" } } }] }), 1100);
    const first = takeStep(stack);
    expect(first.step?.id).toBe("status-B");
    const second = takeStep(first.rest);
    expect(second.step?.id).toBe("verwijder-A");
    expect(takeStep(second.rest).step).toBeNull();
  });

  it("de knop in een melding haalt precies zijn eigen stap van de stapel", () => {
    let stack: UndoStep[] = [];
    for (const id of ["a", "b", "c"]) stack = pushStep(stack, step(id), 0);
    const { step: s, rest } = takeStep(stack, "a");
    expect(s?.id).toBe("a");
    expect(rest.map((x) => x.id)).toEqual(["b", "c"]);
    // Al teruggedraaid (bijvoorbeeld eerst met Ctrl+Z): de knop doet dan niets.
    expect(takeStep(rest, "a").step).toBeNull();
    expect(takeStep(rest, "a").rest.map((x) => x.id)).toEqual(["b", "c"]);
  });

  it("houdt de laatste twintig stappen", () => {
    let stack: UndoStep[] = [];
    for (let i = 0; i < UNDO_LIMIT + 5; i++) stack = pushStep(stack, step(`s${i}`), i * 10_000);
    expect(stack).toHaveLength(UNDO_LIMIT);
    expect(stack[0]!.id).toBe("s5");
  });

  it("slaat lege stappen over (een toevoeging die niet lukte)", () => {
    let stack: UndoStep[] = [];
    stack = pushStep(stack, step("echt"), 0);
    stack = pushStep(stack, step("leeg", { isEmpty: () => true }), 0);
    const { step: s, rest } = takeStep(stack);
    expect(s?.id).toBe("echt");
    expect(rest).toEqual([]);
  });

  it("typen in dezelfde naam kort na elkaar is één stap, met de oudste waarde ervoor", () => {
    const cell = (before: string, after: string): UndoStep =>
      step(`t-${after}`, { mergeKey: "cell:r1:title", cells: [{ rowId: "r1", before: { title: before, props: {} }, after: { title: after, props: {} } }] });
    let stack: UndoStep[] = [];
    stack = pushStep(stack, cell("Banner", "Banner c"), 0);
    stack = pushStep(stack, cell("Banner c", "Banner ch"), 500);
    stack = pushStep(stack, cell("Banner ch", "Banner check"), 900);
    expect(stack).toHaveLength(1);
    expect(stack[0]!.cells).toEqual([{ rowId: "r1", before: { title: "Banner", props: {} }, after: { title: "Banner check", props: {} } }]);
    // Langer dan even later: een nieuwe stap.
    stack = pushStep(stack, cell("Banner check", "Banner checken"), 900 + MERGE_MS + 1);
    expect(stack).toHaveLength(2);
    // Een ander veld: ook een nieuwe stap.
    stack = pushStep(stack, step("status", { mergeKey: "cell:r1:s", cells: [{ rowId: "r1", before: { props: { s: null } }, after: { props: { s: "o1" } } }] }), 900 + MERGE_MS + 2);
    expect(stack).toHaveLength(3);
  });

  it("samengestelde stappen draaien alles terug, in omgekeerde volgorde, en laden één keer (BO-3)", async () => {
    const order: string[] = [];
    const restore = (id: string): UndoStep => step(id, { run: async () => (order.push(id), { restored: 1, skipped: 0, reload: true }) });
    // Een item met twee subitems verwijderd: eerst de subitems, dan het item.
    const combined = combineSteps("x", "Item teruggezet", [restore("sub1"), restore("sub2"), restore("item")]);
    const out = (await combined.run(combined)) as UndoOutcome;
    expect(order).toEqual(["item", "sub2", "sub1"]);
    expect(out).toEqual({ restored: 3, skipped: 0, reload: true });
  });

  it("een samengestelde stap kan nog groeien (items die na het plakken worden gemaakt)", async () => {
    const steps: UndoStep[] = [];
    const combined = combineSteps("p", "Plakken teruggedraaid", steps);
    expect(combined.isEmpty?.()).toBe(true);
    let created: string | null = null;
    steps.push(step("nieuw", { isEmpty: () => !created }));
    expect(combined.isEmpty?.()).toBe(true);
    created = "r9";
    expect(combined.isEmpty?.()).toBe(false);
    expect(await combined.run(combined)).toEqual({ restored: 1, skipped: 0 });
  });

  it("vergelijkt celwaarden zoals ze op het scherm staan", () => {
    expect(sameValue(null, "")).toBe(true);
    expect(sameValue(null, [])).toBe(true);
    expect(sameValue(null, false)).toBe(true);
    expect(sameValue({ start: "2026-12-01", end: "2026-12-03" }, { end: "2026-12-03", start: "2026-12-01" })).toBe(true);
    expect(sameValue(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameValue("o1", "o2")).toBe(false);
    expect(sameValue(0, null)).toBe(false);
    expect(sameValue(true, null)).toBe(false);
  });

  it("onthoudt alleen de velden die echt veranderden (BO-4)", () => {
    const current = row("Banner", { s: "o1", d: { start: "2026-12-01" } });
    expect(diffCells("r1", current, { props: { s: "o1" } })).toBeNull();
    expect(diffCells("r1", current, { title: "Banner", props: { s: "o2", d: { start: "2026-12-01" } } })).toEqual({
      rowId: "r1",
      before: { props: { s: "o1" } },
      after: { props: { s: "o2" } },
    });
    expect(diffCells("r1", current, { title: "Banner 2", props: {} })).toEqual({ rowId: "r1", before: { title: "Banner", props: {} }, after: { title: "Banner 2", props: {} } });
  });

  it("conflictregel: zet alleen terug wat nog is wat jij achterliet", () => {
    const change = { rowId: "r1", before: { title: "Oud", props: { s: "o1", p: ["u1"] } }, after: { title: "Nieuw", props: { s: "o2", p: ["u2"] } } };
    // Niemand kwam eraan: alles terug.
    expect(revertPatch(row("Nieuw", { s: "o2", p: ["u2"] }), change)).toMatchObject({ patch: { title: "Oud", props: { s: "o1", p: ["u1"] } }, restored: 3, skipped: 0, conflicts: [] });
    // Een collega zette de status intussen op Klaar: die blijft staan, de rest gaat terug.
    expect(revertPatch(row("Nieuw", { s: "o3", p: ["u2"] }), change)).toMatchObject({
      patch: { title: "Oud", props: { p: ["u1"] } }, restored: 2, skipped: 1, conflicts: [{ rowId: "r1", property: "s", left: "o2" }],
    });
    // Alles intussen anders: niets overschrijven.
    expect(revertPatch(row("Anders", { s: "o3", p: [] }), change)).toMatchObject({ patch: null, restored: 0, skipped: 3 });
    // Stond het al terug (Opnieuw nadat een deel wel lukte): niets te doen, en geen conflict.
    expect(revertPatch(row("Oud", { s: "o1", p: ["u2"] }), change)).toMatchObject({ patch: { props: { p: ["u1"] } }, restored: 3, skipped: 0 });
    // Het item is weg: niets terug.
    expect(revertPatch(undefined, change)).toMatchObject({ patch: null, restored: 0, skipped: 3 });
  });

  it("een lege oude waarde gaat terug als leeg", () => {
    const change = { rowId: "r1", before: { props: { d: null } }, after: { props: { d: { start: "2026-12-24" } } } };
    expect(revertPatch(row("x", { d: { start: "2026-12-24" } }), change).patch).toEqual({ props: { d: null } });
  });

  it("voegt celwijzigingen samen per rij en veld", () => {
    const merged = mergeCells(
      [{ rowId: "r1", before: { props: { s: "o1" } }, after: { props: { s: "o2" } } }],
      [
        { rowId: "r1", before: { props: { s: "o2", d: null } }, after: { props: { s: "o3", d: { start: "2026-12-24" } } } },
        { rowId: "r2", before: { title: "a", props: {} }, after: { title: "b", props: {} } },
      ],
    );
    expect(merged).toEqual([
      { rowId: "r1", before: { props: { s: "o1", d: null } }, after: { props: { s: "o3", d: { start: "2026-12-24" } } } },
      { rowId: "r2", before: { title: "a", props: {} }, after: { title: "b", props: {} } },
    ]);
  });

  it("niet opgeslagen: de wijziging verdwijnt uit de stappen, ook binnen een bulkactie en na samenvoegen", () => {
    const cell = (id: string, rowId: string, before: string, after: string) => step(id, { cells: [{ rowId, before: { props: { s: before } }, after: { props: { s: after } } }] });
    // Gewoon mislukt: de stap is leeg en Ctrl+Z pakt de stap eronder.
    const stack = [step("eerder"), cell("mislukt", "r1", "o1", "o2")];
    forgetChange(stack, "r1", "s", "o2", "o1");
    expect(takeStep(stack).step?.id).toBe("eerder");
    // Eerst gelukt (o1 naar o2), daarna mislukt (naar o3), samen één stap: de eerste blijft over.
    const merged = pushStep([cell("a", "r1", "o1", "o2")].map((s) => ({ ...s, mergeKey: "m", at: 0 })), { ...cell("b", "r1", "o2", "o3"), mergeKey: "m" }, 100);
    forgetChange(merged, "r1", "s", "o3", "o2");
    expect(merged[0]!.cells).toEqual([{ rowId: "r1", before: { props: { s: "o1" } }, after: { props: { s: "o2" } } }]);
    // In een bulkactie: alleen het mislukte item valt weg; mislukt alles, dan is de bulkactie leeg.
    const bulk = combineSteps("bulk", "bulk", [cell("x", "r1", "o1", "o2"), cell("y", "r2", "o1", "o2")]);
    forgetChange([bulk], "r1", "s", "o2", "o1");
    expect(bulk.isEmpty!()).toBe(false);
    forgetChange([bulk], "r2", "s", "o2", "o1");
    expect(bulk.isEmpty!()).toBe(true);
    // Een naam.
    const naam = [step("naam", { cells: [{ rowId: "r1", before: { title: "Oud", props: {} }, after: { title: "Nieuw", props: {} } }] })];
    forgetChange(naam, "r1", "title", "Nieuw", "Oud");
    expect(takeStep(naam).step).toBeNull();
  });

  it("weet waar een verplaatst item terug moet", () => {
    const order = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(previousNeighbour(order, "a")).toBe("b");
    expect(previousNeighbour(order, "c")).toBeNull();
    expect(previousNeighbour(order, "x")).toBeUndefined();
  });
});
