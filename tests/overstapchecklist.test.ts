import { beforeAll, describe, expect, it } from "vitest";
import { sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, getDatabase, saveSchema } from "@/lib/databases";
import { saveAutomation } from "@/lib/automations";
import { closeBoardChecklist, getBoardChecklist, setChecklistItem, startBoardChecklist } from "@/lib/board-checklist";
import { checklistItems, notesFromImport, toggleDone } from "@/lib/board-checklist-model";
import { createSharedSpace } from "@/lib/spaces";
import { runTool } from "@/lib/api/tools";
import { newId } from "@/lib/db-model";

/** Overstapchecklist per bord (fase 7, plan 6.3). */

const facts = { audience: 1, views: 1, hasDue: false, automations: 0 };

describe("overstapchecklist (model)", () => {
  it("vinkt vanzelf af wat Homebase ziet, en telt zelf afgevinkte punten mee", () => {
    const s = checklistItems({ source: "hand", notes: {}, done: ["eigenaar"], facts: { audience: 3, views: 2, hasDue: true, automations: 0 } });
    expect(s.items.map((i) => i.id)).toEqual(["eigenaar", "delen", "deadline", "weergaven", "automatiseringen", "collegas"]);
    const by = Object.fromEntries(s.items.map((i) => [i.id, i]));
    expect(by.eigenaar).toMatchObject({ done: true, auto: false });
    expect(by.delen).toMatchObject({ done: true, auto: true });
    expect(by.automatiseringen).toMatchObject({ done: false, auto: false });
    expect(s).toMatchObject({ doneCount: 4, total: 6, closed: false });
  });

  it("punten uit het importlog alleen als er iets was, met hooguit 10 details", () => {
    const missing = Array.from({ length: 12 }, (_, i) => `Item ${i}: bestand.pdf`);
    const notes = notesFromImport({ unknownPeople: ["Iemand"], skipped: { Budget: 3 }, missingFiles: missing });
    const s = checklistItems({ source: "monday", notes, done: [], facts });
    const by = Object.fromEntries(s.items.map((i) => [i.id, i]));
    expect(by.personen?.details).toEqual(["Iemand"]);
    expect(by.kolommen?.details).toEqual(["Budget (3)"]);
    expect(by.bijlagen?.details).toHaveLength(10);
    expect(by.bijlagen?.more).toBe(12);
    expect(by.monday).toBeDefined();
    expect(checklistItems({ source: "monday", notes: notesFromImport({ unknownPeople: [], skipped: {}, missingFiles: [] }), done: [], facts }).items.map((i) => i.id)).not.toContain("personen");
  });

  it("afvinken houdt een vaste volgorde en negeert onbekende punten", () => {
    expect(toggleDone(["collegas", "onzin"], "eigenaar", true)).toEqual(["eigenaar", "collegas"]);
    expect(toggleDone(["eigenaar", "collegas"], "eigenaar", false)).toEqual(["collegas"]);
  });
});

describe("overstapchecklist (database)", () => {
  const stamp = Date.now();
  let ann: CurrentUser, bob: CurrentUser, board: string;
  const cu = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `ovs-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };

  beforeAll(async () => {
    [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
    const team = (await createSharedSpace(ann, `Overstap ${stamp}`)).id;
    board = (await createDatabase(ann, { spaceId: team }, { title: "Campagnes", template: "bord" })).id;
  });

  it("een bord heeft standaard geen checklist; de eigenaar start hem", async () => {
    expect(await getBoardChecklist(ann, board)).toBeNull();
    const list = await startBoardChecklist(ann, board);
    expect(list.source).toBe("hand");
    expect(list.canManage).toBe(true);
    expect(list.items.map((i) => i.id)).not.toContain("monday");
  });

  it("delen, een weergave en een automatisering vinken vanzelf af", async () => {
    const before = (await getBoardChecklist(ann, board))!;
    const item = (l: typeof before, id: string) => l.items.find((i) => i.id === id)!;
    expect(item(before, "delen").done).toBe(false);
    expect(item(before, "automatiseringen").done).toBe(false);

    await sharePage(ann, board, bob.id, "edit");
    const data = await getDatabase(ann, board);
    await saveSchema(ann, board, { ...data.schema, views: [...data.schema.views, { id: newId("v"), name: "Extra", type: "board" }] });
    const status = data.schema.properties.find((p) => p.type === "status" && p.id !== data.schema.board!.groupProperty)!;
    const datum = data.schema.properties.find((p) => p.type === "date")!;
    await saveAutomation(ann, board, { name: "Klaar", trigger: { type: "columnChanged", column: status.id, to: status.options![0]!.id }, actions: [{ type: "setValue", column: datum.id, value: { start: "2027-01-04" } }] });

    const after = (await getBoardChecklist(ann, board))!;
    expect(item(after, "delen")).toMatchObject({ done: true, auto: true });
    expect(item(after, "weergaven")).toMatchObject({ done: true, auto: true });
    expect(item(after, "automatiseringen")).toMatchObject({ done: true, auto: true });
    expect(after.doneCount).toBeGreaterThan(before.doneCount);
  });

  it("alleen wie het bord beheert, vinkt af en sluit", async () => {
    expect((await getBoardChecklist(bob, board))?.canManage).toBe(false);
    await expect(setChecklistItem(bob, board, "eigenaar", true)).rejects.toThrow(/eigenaar/);
    const list = await setChecklistItem(ann, board, "eigenaar", true);
    expect(list.items.find((i) => i.id === "eigenaar")?.done).toBe(true);
    expect((await closeBoardChecklist(ann, board, true)).closed).toBe(true);
    // Opnieuw starten opent hem weer, met wat al afgevinkt was.
    const again = await startBoardChecklist(ann, board);
    expect(again.closed).toBe(false);
    expect(again.items.find((i) => i.id === "eigenaar")?.done).toBe(true);
  });

  it("via de API en MCP", async () => {
    const got = (await runTool(ann, "get_board_checklist", { boardId: board })) as { total: number };
    expect(got.total).toBeGreaterThan(0);
    const r = (await runTool(ann, "update_board_checklist", { boardId: board, action: "check", item: "collegas" })) as { items: { id: string; done: boolean }[] };
    expect(r.items.find((i) => i.id === "collegas")?.done).toBe(true);
    await expect(runTool(ann, "update_board_checklist", { boardId: board, action: "check" })).rejects.toThrow(/item/);
    expect(((await runTool(ann, "update_board_checklist", { boardId: board, action: "close" })) as { closed: boolean }).closed).toBe(true);
  });
});
