import { describe, expect, it, vi } from "vitest";
import { isRedoKey, isTextField, isUndoKey, UndoStack, type NewUndoStep } from "@/lib/undo-stack";
import { revertPatch, takeNext, type CellChange, type UndoStep } from "@/lib/undo-model";
import { t } from "@/lib/teksten";
import { conflictTekst } from "@/lib/undo-conflict";

/** F3 (docs/ux-visie.md 3.1): één ongedaan-maken-laag voor de hele app, één stapel per tabblad. */

const log: string[] = [];
const step = (name: string, extra: Partial<NewUndoStep> = {}): NewUndoStep => ({
  label: `${name} teruggezet`,
  run: async () => {
    log.push(name);
    return { restored: 1, skipped: 0 };
  },
  ...extra,
});

describe("de ongedaan-maken-laag", () => {
  it("Ctrl+Z pakt altijd je laatste stap, over schermen heen", async () => {
    log.length = 0;
    const stack = new UndoStack();
    stack.push(step("bord-status", { scope: "db:1" }));
    stack.push(step("afvinken", { scope: "mijn-werk" }));
    stack.push(step("gelezen", { scope: "inbox" }));
    expect((await stack.undo()).text).toBe("gelezen teruggezet");
    expect((await stack.undo()).text).toBe("afvinken teruggezet");
    expect((await stack.undo()).text).toBe("bord-status teruggezet");
    expect(log).toEqual(["gelezen", "afvinken", "bord-status"]);
    const leeg = await stack.undo();
    expect(leeg.status).toBe("none");
    expect(leeg.text).toBe(t("ongedaan.niets"));
  });

  it("de knop in een melding draait precies zijn eigen stap terug, één keer", async () => {
    log.length = 0;
    const stack = new UndoStack();
    const a = stack.push(step("a", { scope: "mijn-werk" }))!;
    stack.push(step("b", { scope: "db:1" }));
    stack.push(step("c", { scope: "inbox" }));
    const r = await stack.undo(a);
    expect(r).toMatchObject({ status: "done", text: "a teruggezet", stepId: a });
    expect(log).toEqual(["a"]);
    expect(stack.list().map((s) => s.label)).toEqual(["b teruggezet", "c teruggezet"]);
    // Nog eens op dezelfde knop (of eerst met Ctrl+Z gedaan): niets meer, wel een korte melding.
    expect(await stack.undo(a)).toMatchObject({ status: "missing", text: t("ongedaan.alTerug") });
    expect(log).toEqual(["a"]);
  });

  it("slaat een verlopen stap over met een korte melding, en draait dan niets anders terug", async () => {
    log.length = 0;
    const stack = new UndoStack();
    stack.push(step("afvinken", { scope: "mijn-werk" }));
    // Een celwaarde op een bord dat intussen dicht is (navigeren naar een ander scherm).
    stack.push(step("status", { scope: "db:weg", needsScope: true }));
    const r = await stack.undo();
    expect(r.status).toBe("expired");
    expect(r.text).toBe(t("ongedaan.verlopen"));
    expect(log).toEqual([]);
    expect(stack.list()).toHaveLength(1);
    // De volgende keer: de stap daarvoor.
    expect((await stack.undo()).text).toBe("afvinken teruggezet");
  });

  it("een stap die het scherm nodig heeft, werkt weer zodra dat scherm open is, met wat er nu op staat", async () => {
    const stack = new UndoStack();
    const seen: unknown[] = [];
    stack.push({ label: "Status teruggezet", scope: "db:1", needsScope: true, run: async (_s, live) => (seen.push(live), { restored: 1, skipped: 0 }) });
    const off = stack.registerScope("db:1", { live: { versie: 2 } });
    expect(stack.isAlive("db:1")).toBe(true);
    expect((await stack.undo()).status).toBe("done");
    expect(seen).toEqual([{ versie: 2 }]);
    off();
    expect(stack.isAlive("db:1")).toBe(false);
  });

  it("een stap die alleen de server nodig heeft, werkt ook als zijn scherm dicht is", async () => {
    log.length = 0;
    const stack = new UndoStack();
    stack.push(step("uit-prullenbak", { scope: "db:dicht" }));
    expect((await stack.undo()).status).toBe("done");
    expect(log).toEqual(["uit-prullenbak"]);
  });

  it("laadt het scherm van de stap opnieuw als de stap daarom vraagt", async () => {
    const stack = new UndoStack();
    const reload = vi.fn();
    stack.registerScope("inbox", { reload });
    stack.push({ label: "Weer ongelezen", scope: "inbox", run: async () => ({ restored: 1, skipped: 0, reload: true }) });
    stack.push({ label: "Gelezen", scope: "inbox", run: async () => ({ restored: 1, skipped: 0 }) });
    await stack.undo();
    expect(reload).not.toHaveBeenCalled();
    await stack.undo();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("conflictregel: wat intussen weer gewijzigd is, blijft staan en dat staat in de melding", async () => {
    const stack = new UndoStack();
    // Wat er nu op het bord staat: een collega zette de status op Klaar, de naam staat nog zoals jij hem achterliet.
    const nu = { title: "Nieuw", props: { s: "klaar" } };
    const change: CellChange = { rowId: "r1", before: { title: "Oud", props: { s: "bezig" } }, after: { title: "Nieuw", props: { s: "review" } } };
    const cellStep = (label: string): NewUndoStep => ({
      label,
      scope: "db:1",
      needsScope: true,
      cells: [change],
      run: async (s) => {
        const r = revertPatch(nu, s.cells![0]!);
        return { restored: r.restored, skipped: r.skipped, conflicts: r.conflicts };
      },
    });
    stack.registerScope("db:1", {});
    stack.push(cellStep("Wijziging teruggedraaid"));
    const deels = await stack.undo();
    expect(deels.status).toBe("partial");
    expect(deels.text).toBe(t("ongedaanBord.deels", { stap: "Wijziging teruggedraaid" }));
    // Welk veld bleef staan: daarmee vraagt de melding wie het wijzigde ("Kim wijzigde dit om 14:10 · Bekijk").
    expect(deels).toMatchObject({ label: "Wijziging teruggedraaid", conflict: { rowId: "r1", property: "s", left: "review" } });
    stack.push({ label: "Status teruggezet", scope: "db:1", run: async () => ({ restored: 0, skipped: 1 }) });
    const niets = await stack.undo();
    expect(niets).toMatchObject({ status: "conflict", text: t("ongedaanBord.conflict") });
  });

  it("de conflicttekst: wie en wanneer, in Amsterdam", () => {
    const today = "2026-12-24";
    expect(conflictTekst({ by: "Kim", at: "2026-12-24T13:10:00Z", mine: false }, today)).toBe("Kim wijzigde dit om 14:10; niet teruggezet");
    expect(conflictTekst({ by: "Kim", at: "2026-12-23T13:10:00Z", mine: false }, today)).toBe("Kim wijzigde dit gisteren om 14:10; niet teruggezet");
    expect(conflictTekst({ by: "Kim", at: "2026-12-18T23:30:00Z", mine: false }, today)).toBe("Kim wijzigde dit op za 19 dec om 00:30; niet teruggezet");
    expect(conflictTekst({ by: "Ann", at: "2026-12-24T13:10:00Z", mine: true }, today)).toBe("Je wijzigde dit zelf om 14:10; niet teruggezet");
  });

  it("mislukt terugdraaien: de stap komt terug, het scherm hoort het, en Opnieuw probeert het nog eens", async () => {
    const stack = new UndoStack();
    const onError = vi.fn();
    stack.registerScope("mijn-werk", { onError });
    let keer = 0;
    const id = stack.push({
      label: "Weer open",
      scope: "mijn-werk",
      run: async () => {
        if (++keer === 1) throw new Error("geen verbinding");
        return { restored: 1, skipped: 0 };
      },
    })!;
    const fout = await stack.undo();
    expect(fout).toMatchObject({ status: "error", text: t("ongedaan.mislukt"), stepId: id });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(stack.list().map((s) => s.id)).toEqual([id]);
    expect((await stack.undo(id)).status).toBe("done");
    expect(stack.list()).toEqual([]);
  });

  it("samengestelde acties zijn één stap, ook als er later nog iets bij komt", async () => {
    log.length = 0;
    const stack = new UndoStack();
    const { stepId, bucket } = stack.batch("2 items teruggezet", () => {
      stack.push(step("item"));
      stack.push(step("subitem"));
    }, { scope: "db:1" });
    expect(stack.list()).toHaveLength(1);
    expect(stack.list()[0]!.scope).toBe("db:1");
    // Plakken: de server maakt het item pas later; de stap groeit mee.
    const open = stack.batch("Plakken teruggedraaid", () => undefined, { keepOpen: true, scope: "db:1" });
    stack.push(step("geplakt"), open.bucket);
    expect(stack.list()).toHaveLength(2);
    expect((await stack.undo()).text).toBe("Plakken teruggedraaid");
    expect(log).toEqual(["geplakt"]);
    expect((await stack.undo(stepId!)).text).toBe("2 items teruggezet");
    expect(log).toEqual(["geplakt", "subitem", "item"]);
    expect(bucket).toHaveLength(2);
  });

  it("slaat lege stappen stil over (een toevoeging die niet lukte)", async () => {
    log.length = 0;
    const stack = new UndoStack();
    stack.push(step("echt"));
    stack.push(step("leeg", { isEmpty: () => true }));
    expect((await stack.undo()).text).toBe("echt teruggezet");
    expect(log).toEqual(["echt"]);
  });

  it("houdt een maximum aan stappen, en typen in dezelfde naam is één stap", () => {
    let now = 0;
    const stack = new UndoStack({ limit: 3, now: () => now });
    for (let i = 0; i < 5; i++) stack.push(step(`s${i}`));
    expect(stack.list().map((s) => s.label)).toEqual(["s2 teruggezet", "s3 teruggezet", "s4 teruggezet"]);
    const naam = (after: string): NewUndoStep => ({ ...step("naam"), mergeKey: "cell:r1:title", cells: [{ rowId: "r1", before: { title: "a", props: {} }, after: { title: after, props: {} } }] });
    const eerste = stack.push(naam("ab"));
    now = 500;
    const tweede = stack.push(naam("abc"));
    expect(tweede).toBe(eerste);
    expect(stack.list()).toHaveLength(3);
  });

  it("drop haalt een stap weg zonder hem terug te draaien", async () => {
    log.length = 0;
    const stack = new UndoStack();
    const id = stack.push(step("mislukt"))!;
    stack.drop(id);
    expect((await stack.undo()).status).toBe("none");
    expect(log).toEqual([]);
  });

  it("takeNext: een verlopen stap met id (de knop) komt ook terug als verlopen", () => {
    const s: UndoStep = { id: "x", label: "x", scope: "db:1", needsScope: true, run: async () => undefined };
    expect(takeNext([s], { id: "x", alive: () => false })).toMatchObject({ step: null, expired: s, rest: [] });
    expect(takeNext([s], { id: "x", alive: () => true })).toMatchObject({ step: s, expired: null, rest: [] });
  });
});

describe("toetsen en tekstvelden", () => {
  it("herkent Ctrl+Z, Cmd+Z en opnieuw doen", () => {
    const k = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });
    expect(isUndoKey(k("z", { ctrlKey: true }))).toBe(true);
    expect(isUndoKey(k("Z", { metaKey: true }))).toBe(true);
    expect(isUndoKey(k("z"))).toBe(false);
    expect(isUndoKey(k("z", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isRedoKey(k("z", { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isRedoKey(k("y", { ctrlKey: true }))).toBe(true);
  });

  it("in een tekstveld blijft Ctrl+Z voor de tekst; op een knop, vinkje of bord niet", () => {
    // Een klein nepelement: alleen closest, tagName en getAttribute zijn nodig.
    const el = (chain: { tag: string; attrs?: Record<string, string> }[]) => {
      const nodes = chain.map((c) => ({ tagName: c.tag.toUpperCase(), getAttribute: (n: string) => c.attrs?.[n] ?? null, matches: (sel: string) => matches(c, sel) }));
      const matches = (c: { tag: string; attrs?: Record<string, string> }, sel: string) =>
        sel.split(",").some((s) => {
          s = s.trim();
          if (s === "[contenteditable]") return c.attrs?.contenteditable !== undefined;
          return s === c.tag;
        });
      return { closest: (sel: string) => (nodes.find((n) => n.matches(sel)) as unknown as Element) ?? null };
    };
    expect(isTextField(el([{ tag: "textarea" }]))).toBe(true);
    expect(isTextField(el([{ tag: "input", attrs: { type: "text" } }]))).toBe(true);
    expect(isTextField(el([{ tag: "input" }]))).toBe(true);
    expect(isTextField(el([{ tag: "input", attrs: { type: "checkbox" } }]))).toBe(false);
    expect(isTextField(el([{ tag: "button" }]))).toBe(false);
    expect(isTextField(el([{ tag: "p" }, { tag: "div", attrs: { contenteditable: "true" } }]))).toBe(true);
    // Een bord midden op een pagina: het blok eromheen is contenteditable="false".
    expect(isTextField(el([{ tag: "button" }, { tag: "div", attrs: { contenteditable: "false" } }, { tag: "div", attrs: { contenteditable: "true" } }]))).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});
