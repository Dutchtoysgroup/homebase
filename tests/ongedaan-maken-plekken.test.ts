import { describe, expect, it, vi } from "vitest";
import { UndoStack } from "@/lib/undo-stack";
import { t } from "@/lib/teksten";
import {
  archiveRestoreStep,
  archiveTrashStep,
  isPlace,
  must,
  pageDuplicateStep,
  pageMoveStep,
  pageRestoreStep,
  pageTrashStep,
  shotCancelStep,
  timeEntryBack,
  timeEntryStep,
  versionRestoreStep,
} from "@/lib/undo-steps";

/**
 * Batch 3, ronde 2 (F3, besluit 47): de plekken die eerst een confirm() hadden of geen terugweg. Elke handeling is één
 * stap; Ctrl+Z (undo zonder id) en de knop in de melding (undo met id) draaien hem terug.
 */

const ok = { ok: true as const };
const nee = { ok: false as const, error: "Je mag dit niet." };
const PAGE = { id: "11111111-1111-4111-8111-111111111111", title: "Plan" };
const SPACE = "space:22222222-2222-4222-8222-222222222222";

describe("pagina's", () => {
  it("naar de prullenbak: Ctrl+Z zet hem terug en werkt het scherm bij", async () => {
    const stack = new UndoStack();
    const restore = vi.fn(async () => ok);
    const after = vi.fn();
    stack.push(pageTrashStep(PAGE, { restore, after }));
    const r = await stack.undo();
    expect(r).toMatchObject({ status: "done", text: t("ongedaan2.pagina.uitPrullenbak", { titel: "Plan" }) });
    expect(restore).toHaveBeenCalledWith(PAGE.id);
    expect(after).toHaveBeenCalledOnce();
    expect(stack.list()).toHaveLength(0);
  });

  it("lukt terugzetten niet, dan blijft de stap staan (Opnieuw)", async () => {
    const stack = new UndoStack();
    const restore = vi.fn(async () => nee as typeof nee | typeof ok);
    const id = stack.push(pageTrashStep(PAGE, { restore }))!;
    expect((await stack.undo(id)).status).toBe("error");
    expect(stack.list()).toHaveLength(1);
    restore.mockResolvedValueOnce(ok);
    expect((await stack.undo(id)).status).toBe("done");
  });

  it("terugzetten uit de prullenbak: Ongedaan maken zet hem er weer in", async () => {
    const stack = new UndoStack();
    const trash = vi.fn(async () => ok);
    const id = stack.push(pageRestoreStep({ ...PAGE, title: "" }, { trash }))!;
    expect((await stack.undo(id)).text).toBe(t("ongedaan2.pagina.weerInPrullenbak", { titel: t("item.naamloos") }));
    expect(trash).toHaveBeenCalledWith(PAGE.id);
  });

  it("verplaatsen gaat terug naar de oude plek; dupliceren zet de kopie in de prullenbak", async () => {
    const stack = new UndoStack();
    const move = vi.fn(async () => ok);
    const trash = vi.fn(async () => ok);
    stack.push(pageMoveStep(PAGE, SPACE, { move }));
    stack.push(pageDuplicateStep({ id: "kopie", title: "Plan (kopie)" }, { trash }));
    expect((await stack.undo()).text).toBe(t("ongedaan2.pagina.kopieWeg", { titel: "Plan (kopie)" }));
    expect(trash).toHaveBeenCalledWith("kopie");
    expect((await stack.undo()).text).toBe(t("ongedaan2.pagina.terugVerplaatst", { titel: "Plan" }));
    expect(move).toHaveBeenCalledWith(PAGE.id, SPACE);
  });

  it("herkent alleen echte plekken", () => {
    expect(isPlace(SPACE)).toBe(true);
    expect(isPlace(`page:${PAGE.id}`)).toBe(true);
    expect(isPlace("space:")).toBe(false);
    expect(isPlace("elders:1")).toBe(false);
    expect(isPlace(undefined)).toBe(false);
  });

  it("must: { ok: false } is een fout met de tekst van de server", async () => {
    await expect(must(Promise.resolve(nee))).rejects.toThrow("Je mag dit niet.");
    await expect(must(Promise.resolve({ ok: true as const, from: SPACE }))).resolves.toMatchObject({ from: SPACE });
  });
});

describe("een versie terugzetten", () => {
  const current = (updatedAt: string) => async () => ({ ok: true as const, current: { updatedAt } });

  it("zet de stand van vlak ervoor terug als niemand de pagina intussen wijzigde", async () => {
    const stack = new UndoStack();
    const restore = vi.fn(async () => ok);
    stack.push(versionRestoreStep({ savedVersionId: "v-voor", updatedAt: "2026-12-20T10:00:00.000Z" }, { current: current("2026-12-20T10:00:00.000Z"), restore }));
    expect(await stack.undo()).toMatchObject({ status: "done", text: t("ongedaan2.versie.terug") });
    expect(restore).toHaveBeenCalledWith("v-voor");
  });

  it("conflictregel: intussen gewijzigd, dan niets terugzetten", async () => {
    const stack = new UndoStack();
    const restore = vi.fn(async () => ok);
    stack.push(versionRestoreStep({ savedVersionId: "v-voor", updatedAt: "2026-12-20T10:00:00.000Z" }, { current: current("2026-12-20T10:05:00.000Z"), restore }));
    expect(await stack.undo()).toMatchObject({ status: "conflict", text: t("ongedaanBord.conflict") });
    expect(restore).not.toHaveBeenCalled();
  });
});

describe("uren", () => {
  const entry = { pageId: PAGE.id, endedAt: "2026-12-18T10:02:00.000Z", seconds: 3725, day: "2026-12-18", note: "overleg" };

  it("zet dezelfde minuten op dezelfde dag terug, met de notitie", async () => {
    expect(timeEntryBack(entry)).toEqual({ minutes: 62, day: "2026-12-18", note: "overleg" });
    expect(timeEntryBack({ ...entry, seconds: 20, note: null })).toEqual({ minutes: 1, day: "2026-12-18", note: "" });
    const stack = new UndoStack();
    const log = vi.fn(async () => ok);
    stack.push(timeEntryStep(entry, { log })!);
    expect((await stack.undo()).text).toBe(t("ongedaan2.tijd.terug"));
    expect(log).toHaveBeenCalledWith(PAGE.id, 62, "2026-12-18", "overleg");
  });

  it("een lopende timer kan niet terug: geen stap (dan blijft de vraag)", () => {
    expect(timeEntryBack({ ...entry, endedAt: null })).toBeNull();
    expect(timeEntryStep({ ...entry, endedAt: null }, { log: async () => ok })).toBeNull();
  });
});

describe("fotobundeling en archief", () => {
  it("bundeling opheffen: dezelfde aanvragen weer samen onder dezelfde naam", async () => {
    const stack = new UndoStack();
    const create = vi.fn(async () => ({ id: "nieuw" }));
    stack.push(shotCancelStep("bord", { title: "Zomer", requests: [{ id: "a" }, { id: "b" }] }, { create }));
    expect((await stack.undo()).text).toBe(t("ongedaan2.foto.terug", { titel: "Zomer" }));
    expect(create).toHaveBeenCalledWith({ boardId: "bord", rowIds: ["a", "b"], title: "Zomer" });
  });

  it("terugzetten uit het archief (meer tegelijk) is één stap; wat niet lukt, telt als niet teruggezet", async () => {
    const stack = new UndoStack();
    const order: string[] = [];
    const archiveItem = vi.fn(async (id: string) => void order.push(`item:${id}`));
    const archiveGroup = vi.fn(async (b: string, g: string) => (order.push(`groep:${b}:${g}`), nee as typeof nee | typeof ok));
    const archiveBoard = vi.fn(async (b: string) => (order.push(`bord:${b}`), ok));
    stack.push(
      archiveRestoreStep(
        [
          { kind: "item", id: "i1", boardId: "b1", title: "Kaart" },
          { kind: "group", id: "g1", boardId: "b1", title: "Oud" },
          { kind: "board", id: "b2", boardId: "b2", title: "Bord" },
        ],
        { archiveItem, archiveGroup, archiveBoard },
      ),
    );
    const r = await stack.undo();
    // Twee van de drie terug: de melding zegt dat niet alles terug kon.
    expect(r).toMatchObject({ status: "partial", text: t("ongedaanBord.deels", { stap: t("ongedaan2.archief.meerWeer", { n: 3 }) }) });
    expect(order).toEqual(["item:i1", "groep:b1:g1", "bord:b2"]);
  });

  it("niets lukt: de stap blijft staan", async () => {
    const stack = new UndoStack();
    stack.push(archiveRestoreStep([{ kind: "group", id: "g1", boardId: "b1", title: "Oud" }], { archiveItem: async () => undefined, archiveGroup: async () => nee, archiveBoard: async () => ok }));
    expect((await stack.undo()).status).toBe("error");
    expect(stack.list()).toHaveLength(1);
  });

  it("naar de prullenbak vanuit het archief: het item komt terug", async () => {
    const stack = new UndoStack();
    const restoreRow = vi.fn(async () => undefined);
    stack.push(archiveTrashStep({ kind: "item", id: "i1", boardId: "b1", title: "Kaart" }, { restoreRow }));
    expect((await stack.undo()).text).toBe(t("ongedaan2.archief.weer", { item: "Kaart" }));
    expect(restoreRow).toHaveBeenCalledWith("i1");
  });
});
