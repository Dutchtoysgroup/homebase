import { beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { itemActivity, pages } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, deleteRow, getDatabase, updateRow } from "@/lib/databases";
import { archiveRow } from "@/lib/archive";
import { saveAutomation } from "@/lib/automations";
import { listActivity, revertActivity, revertActivityBatch, type BatchRevertResult } from "@/lib/activity";
import { checkOwnBatch, inClientBatch, withActivityBatch } from "@/lib/activity-batch";
import { groupByBatch } from "@/lib/activity-model";
import { runTool } from "@/lib/api/tools";
import type { DbSchema, Props } from "@/lib/db-model";

/** Besluit 13: een batchkenmerk op het activiteitenlog, zodat een bulkactie ook na herladen in één stap terug kan. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `batch-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, lezer: CurrentUser, board: string, schema: DbSchema;
let c: { groep: string; eigenaar: string; status: string; datum: string };
let s: { start: string; bezig: string; klaar: string };

const rowState = async (id: string) => {
  const [r] = await db.select({ title: pages.title, props: pages.props, deletedAt: pages.deletedAt, archivedAt: pages.archivedAt }).from(pages).where(eq(pages.id, id));
  return { ...r!, props: (r!.props as Props | null) ?? {} };
};
const batchOf = async (rowId: string) => (await db.select({ batchId: itemActivity.batchId, kind: itemActivity.kind }).from(itemActivity).where(eq(itemActivity.rowId, rowId)));

beforeAll(async () => {
  [ann, bob, lezer] = await Promise.all([cu("Ann"), cu("Bob"), cu("Lezer")]);
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Bulkbord", template: "bord" })).id;
  schema = (await getDatabase(ann, board)).schema;
  const [groep, eigenaar, status, datum] = schema.properties;
  c = { groep: groep!.id, eigenaar: eigenaar!.id, status: status!.id, datum: datum!.id };
  const opt = (name: string) => status!.options!.find((o) => o.name === name)!.id;
  s = { start: opt("Nog niet gestart"), bezig: opt("In de maak"), klaar: opt("Volledig afgerond") };
  await sharePage(ann, board, bob.id, "edit");
  await sharePage(ann, board, lezer.id, "read");
});

describe("batch (puur)", () => {
  it("groepeert regels met hetzelfde kenmerk, ook als er iets tussen zit", () => {
    const e = (id: string, batchId: string | null) => ({ id, batchId });
    const groups = groupByBatch([e("1", "a"), e("2", null), e("3", "a"), e("4", "b"), e("5", null)]);
    expect(groups.map((g) => [g.batchId, g.entries.map((x) => x.id)])).toEqual([
      ["a", ["1", "3"]],
      [null, ["2"]],
      [null, ["4"]], // één regel is geen groep
      [null, ["5"]],
    ]);
  });
});

describe("batch bij bulkacties", () => {
  it("bulk aanpassen (zoals de browser: één id voor alle aanroepen) geeft alle regels hetzelfde kenmerk", async () => {
    const rows = await Promise.all(["A", "B", "C"].map((title) => createRow(ann, board, { title })));
    const batchId = crypto.randomUUID();
    await Promise.all(rows.map((r) => inClientBatch(ann, batchId, () => updateRow(ann, r.id, { props: { [c.status]: s.bezig } }))));
    const log = await listActivity(ann, { databaseId: board });
    const mine = log.filter((e) => e.kind === "updated" && rows.some((r) => r.id === e.rowId));
    expect(mine).toHaveLength(3);
    expect(mine.every((e) => e.batchId === batchId && e.canRevertBatch)).toBe(true);
    // Aanmaken gebeurde los: geen kenmerk.
    expect(log.filter((e) => e.kind === "created" && rows.some((r) => r.id === e.rowId)).every((e) => e.batchId === null)).toBe(true);
    // Iemand anders kan zijn wijzigingen niet in deze batch laten vallen.
    await expect(checkOwnBatch(bob, batchId)).rejects.toThrow(/iemand anders/);
  });

  it("een losse wijziging vlak na de bulkactie wordt geen deel van de batch", async () => {
    const row = await createRow(ann, board, { title: "Los" });
    await withActivityBatch(() => updateRow(ann, row.id, { props: { [c.status]: s.bezig } }));
    await updateRow(ann, row.id, { props: { [c.status]: s.klaar } });
    const updates = (await batchOf(row.id)).filter((r) => r.kind === "updated");
    expect(updates).toHaveLength(2);
    expect(updates.filter((u) => u.batchId === null)).toHaveLength(1);
  });

  it("archiveren, verwijderen met subitems en wat een automatisering erbij doet", async () => {
    const auto = await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Bulk met automatisering", template: "bord" });
    const sch = (await getDatabase(ann, auto.id)).schema;
    const [, , status, datum] = sch.properties;
    const klaar = status!.options!.find((o) => o.name === "Volledig afgerond")!.id;
    await saveAutomation(ann, auto.id, { name: "Datum bij klaar", trigger: { type: "columnChanged", column: status!.id, to: klaar }, actions: [{ type: "setValue", column: datum!.id, value: { start: "2026-12-24" } }] });
    const item = await createRow(ann, auto.id, { title: "Hoofd" });
    const sub = await addSubitem(ann, item.id, { title: "Sub" });
    const other = await createRow(ann, auto.id, { title: "Ander" });
    const batchId = crypto.randomUUID();
    await inClientBatch(ann, batchId, () => updateRow(ann, other.id, { props: { [status!.id]: klaar } }));
    await inClientBatch(ann, batchId, async () => void (await archiveRow(ann, other.id)));
    await Promise.all([sub.id, item.id].map((id) => inClientBatch(ann, batchId, () => deleteRow(ann, id))));
    const all = await db.select().from(itemActivity).where(inArray(itemActivity.rowId, [item.id, sub.id, other.id]));
    const inBatch = all.filter((a) => a.batchId === batchId);
    expect(inBatch.map((a) => a.kind).sort()).toEqual(["deleted", "deleted", "updated", "updated"]);
    // De automatisering (datum) staat los in het log, niet in de bulkactie.
    const viaAuto = all.find((a) => a.via === "Datum bij klaar");
    expect(viaAuto).toBeDefined();
    expect(viaAuto!.batchId).toBeNull();
  });
});

describe("batch terugdraaien", () => {
  it("na herladen (alleen de server): velden, archief en prullenbak in één stap terug, en dat is zelf ook een batch", async () => {
    const a = await createRow(ann, board, { title: "Een", props: { [c.status]: s.start } });
    const b = await createRow(ann, board, { title: "Twee", props: { [c.status]: s.start } });
    const sub = await addSubitem(ann, a.id, { title: "Sub van een" });
    const gone = await createRow(ann, board, { title: "Weg" });
    const startGroup = (await rowState(b.id)).props[c.groep];
    const batchId = crypto.randomUUID();
    await inClientBatch(ann, batchId, async () => {
      await updateRow(ann, a.id, { title: "Een!", props: { [c.status]: s.klaar } });
      await updateRow(ann, b.id, { props: { [c.status]: s.klaar } });
      await archiveRow(ann, b.id);
      await deleteRow(ann, sub.id);
      await deleteRow(ann, gone.id);
    });
    expect((await rowState(b.id)).archivedAt).not.toBeNull();

    const r = await revertActivityBatch(ann, batchId);
    expect(r.skipped).toBe(0);
    expect(r.restored).toBe(6); // naam en status van Een, status en groep van Twee, twee items terug uit de prullenbak
    expect(r.revertBatchId).toBeTruthy();
    const [ea, eb, es, eg] = await Promise.all([a.id, b.id, sub.id, gone.id].map(rowState));
    expect(ea!.title).toBe("Een");
    expect(ea!.props[c.status]).toBe(s.start);
    expect(eb!.props[c.status]).toBe(s.start);
    expect(eb!.props[c.groep]).toBe(startGroup);
    expect(eb!.archivedAt).toBeNull();
    expect(es!.deletedAt).toBeNull();
    expect(eg!.deletedAt).toBeNull();

    // Nog een keer: alles stond al terug.
    const again = await revertActivityBatch(ann, batchId);
    expect(again.restored).toBe(0);
    expect(again.skipped).toBe(0);
    expect(again.revertBatchId).toBeNull();

    // Het terugdraaien zelf is ook in één stap terug te draaien.
    const redo = await revertActivityBatch(ann, r.revertBatchId!);
    expect(redo.skipped).toBe(0);
    expect((await rowState(a.id)).props[c.status]).toBe(s.klaar);
    expect((await rowState(gone.id)).deletedAt).not.toBeNull();
  });

  it("conflictregel: wat een collega daarna wijzigde, blijft staan en dat staat in het antwoord", async () => {
    const a = await createRow(ann, board, { title: "Conflict A", props: { [c.status]: s.start } });
    const b = await createRow(ann, board, { title: "Conflict B", props: { [c.status]: s.start } });
    const batchId = crypto.randomUUID();
    for (const row of [a, b]) await inClientBatch(ann, batchId, () => updateRow(ann, row.id, { props: { [c.status]: s.bezig } }));
    await updateRow(bob, b.id, { props: { [c.status]: s.klaar } });
    const r: BatchRevertResult = await revertActivityBatch(ann, batchId);
    expect(r.restored).toBe(1);
    expect(r.skipped).toBe(1);
    expect((await rowState(a.id)).props[c.status]).toBe(s.start);
    expect((await rowState(b.id)).props[c.status]).toBe(s.klaar);
    const conflict = r.notReverted[0]!;
    expect(conflict).toMatchObject({ rowId: b.id, rowTitle: "Conflict B", field: "Status", reason: "gewijzigd", changedBy: "Bob" });
    expect(conflict.sentence).toMatch(/^Bob wijzigde dit daarna \(.+\); niet teruggezet$/);
    expect(r.reverted[0]).toMatchObject({ rowId: a.id, field: "Status" });
  });

  it("rechten: wie het bord alleen mag lezen (of niet ziet), draait geen batch terug", async () => {
    const row = await createRow(ann, board, { title: "Rechten", props: { [c.status]: s.start } });
    const batchId = crypto.randomUUID();
    await inClientBatch(ann, batchId, () => updateRow(ann, row.id, { props: { [c.status]: s.klaar } }));
    expect((await listActivity(lezer, { rowId: row.id }))[0]!.canRevertBatch).toBe(false);
    await expect(revertActivityBatch(lezer, batchId)).rejects.toThrow(/niet aanpassen/);
    const stranger = await cu("Vreemde");
    await expect(revertActivityBatch(stranger, batchId)).rejects.toThrow();
    await expect(runTool(lezer, "revert_activity", { batchId })).rejects.toThrow(/niet aanpassen/);
    expect((await rowState(row.id)).props[c.status]).toBe(s.klaar);
    // Een collega met bewerkrecht mag het wel (zoals een losse wijziging terugzetten).
    expect((await revertActivityBatch(bob, batchId)).restored).toBe(1);
    await expect(revertActivityBatch(ann, crypto.randomUUID())).rejects.toThrow(/bestaat niet/);
  });
});

describe("batch via de API", () => {
  it("update_rows en add_rows geven een batchId; get_activity toont hem; revert_activity draait de batch terug", async () => {
    const rows = await Promise.all(["X", "Y"].map((title) => createRow(ann, board, { title, props: { [c.status]: s.start } })));
    const upd = (await runTool(ann, "update_rows", { databaseId: board, rowIds: rows.map((r) => r.id), values: { Status: "Volledig afgerond" } })) as { updated: number; batchId: string };
    expect(upd.updated).toBe(2);
    const log = (await runTool(ann, "get_activity", { databaseId: board })) as { rowId: string; batchId: string | null; canRevertBatch: boolean }[];
    const lines = log.filter((e) => e.batchId === upd.batchId);
    expect(lines.map((e) => e.rowId).sort()).toEqual(rows.map((r) => r.id).sort());
    expect(lines.every((e) => e.canRevertBatch)).toBe(true);
    const back = (await runTool(ann, "revert_activity", { batchId: upd.batchId })) as BatchRevertResult;
    expect(back).toMatchObject({ batchId: upd.batchId, restored: 2, skipped: 0 });
    for (const r of rows) expect((await rowState(r.id)).props[c.status]).toBe(s.start);

    const added = (await runTool(ann, "add_rows", { databaseId: board, rows: [{ title: "Nieuw 1" }, { title: "Nieuw 2" }] })) as { rows: { id: string }[]; batchId: string };
    const undone = (await runTool(ann, "revert_activity", { batchId: added.batchId })) as BatchRevertResult;
    expect(undone.restored).toBe(2);
    expect(undone.reverted.every((l) => l.kind === "created")).toBe(true);
    for (const r of added.rows) expect((await rowState(r.id)).deletedAt).not.toBeNull();
  });

  it("bestaande aanroepen met id blijven werken; id en batchId samen of geen van beide is een fout", async () => {
    const row = await createRow(ann, board, { title: "Los via API", props: { [c.status]: s.start } });
    await updateRow(bob, row.id, { props: { [c.status]: s.klaar } });
    const [change] = await listActivity(ann, { rowId: row.id });
    expect(change!.batchId).toBeNull();
    expect(await runTool(ann, "revert_activity", { id: change!.id })).toEqual({ rowId: row.id });
    expect((await rowState(row.id)).props[c.status]).toBe(s.start);
    await expect(runTool(ann, "revert_activity", {})).rejects.toThrow(/batchId/);
    await expect(runTool(ann, "revert_activity", { id: change!.id, batchId: crypto.randomUUID() })).rejects.toThrow(/niet allebei/);
    // revertActivity zelf is ongewijzigd.
    await expect(revertActivity(ann, (await listActivity(ann, { rowId: row.id })).at(-1)!.id)).rejects.toThrow(/gewijzigde kolom/);
  });
});
