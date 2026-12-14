import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { archiveRow, setGroupArchived, unarchiveRow } from "@/lib/archive";
import { listArchive } from "@/lib/archive-list";
import { setBoardRule } from "@/lib/boards";
import { setBoardArchived } from "@/lib/board-owner";
import { runTool } from "@/lib/api/tools";

const boardArchive = async (u: CurrentUser, id: string) => (await listArchive(u, { boardId: id })).entries;

/** 1.60: een echt archief, zoals in Monday. Gearchiveerd werk staat niet op het bord maar in het archief. */

const stamp = Date.now();
let ann: CurrentUser, bob: CurrentUser, bord: string, gp: string, q4: string, q1: string;

beforeAll(async () => {
  const mk = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `archief-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  [ann, bob] = await Promise.all([mk("Ann"), mk("Bob")]);
  bord = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ann, bord, bob.id, "edit");
  const s = (await getDatabase(ann, bord)).schema;
  gp = s.board!.groupProperty;
  [q4, q1] = s.properties.find((p) => p.id === gp)!.options!.map((o) => o.id) as [string, string];
});

describe("archief", () => {
  it("een gearchiveerd item verdwijnt van het bord en staat in het archief, met wanneer, wie en waarvandaan", async () => {
    const item = await createRow(ann, bord, { title: "Black Friday", props: { [gp]: q1 } });
    await createRow(ann, bord, { title: "Subtaak", props: { [gp]: q1 } });
    await archiveRow(bob, item.id);
    expect((await getDatabase(ann, bord, { lazyArchive: true })).rows.some((r) => r.id === item.id)).toBe(false);
    const a = (await boardArchive(ann, bord)).filter((e) => e.kind === "item");
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ id: item.id, title: "Black Friday", archivedBy: { name: "Bob" }, from: { id: q1 }, inGroup: null, canRestore: true });
    expect(a[0]!.archivedAt).toBeTruthy();
  });

  it("terugzetten zet het item in de groep waar het vandaan kwam, en wist de gegevens", async () => {
    const item = await createRow(ann, bord, { title: "Kerst", props: { [gp]: q1 } });
    await archiveRow(ann, item.id);
    expect((await unarchiveRow(ann, item.id)).groupId).toBe(q1);
    const [row] = await db.select({ at: pages.archivedAt, from: pages.archivedFrom, by: pages.archivedBy }).from(pages).where(eq(pages.id, item.id));
    expect(row).toEqual({ at: null, from: null, by: null });
  });

  it("een hele groep archiveren: de groep staat in het archief met zijn items; losse items gaan niet in die groep", async () => {
    const s = await getDatabase(ann, bord);
    const groupProp = s.schema.properties.find((p) => p.id === gp)!;
    const q3 = "oq3test";
    const { saveSchema } = await import("@/lib/databases");
    await saveSchema(ann, bord, { ...s.schema, properties: s.schema.properties.map((p) => (p.id === gp ? { ...p, options: [...groupProp.options!, { id: q3, name: "Q3 2026", color: "blue" as const }] } : p)) }, s.schema);
    const oud = await createRow(ann, bord, { title: "Zomeractie", props: { [gp]: q3 } });
    await setGroupArchived(ann, bord, q3, true);
    const los = await createRow(ann, bord, { title: "Losse flyer", props: { [gp]: q4 } });
    const r = await archiveRow(ann, los.id);
    expect(r.groupId).not.toBe(q3);
    const a = await boardArchive(ann, bord);
    expect(a.find((e) => e.kind === "group" && e.id === q3)).toMatchObject({ title: "Q3 2026", count: 1 });
    expect(a.filter((e) => e.inGroup?.id === q3 && e.kind === "item").map((e) => e.id)).toEqual([oud.id]);
    expect(a.find((e) => e.id === los.id)?.inGroup).toBeNull();
  });

  it("het overkoepelende archief toont items, groepen en gearchiveerde borden die jij kunt zien", async () => {
    const all = await listArchive(bob);
    expect(all.boards.find((x) => x.id === bord)!.title).toBe("Campagnes");
    expect(all.entries.some((e) => e.kind === "group" && e.title === "Q3 2026" && e.boardId === bord)).toBe(true);
    // Een gearchiveerd bord staat er ook.
    const ander = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Oud bord", template: "bord" })).id;
    await setBoardArchived(ann, ander, true);
    expect((await listArchive(ann)).entries.some((x) => x.kind === "board" && x.id === ander)).toBe(true);
    expect((await listArchive(bob)).entries.some((x) => x.id === ander)).toBe(false);
  });

  it("afgeschermde groepen zie je ook in het archief niet", async () => {
    await setBoardRule(ann, bord, { targetType: "group", targetId: "oq3test", viewers: [ann.id], editors: null });
    expect((await boardArchive(bob, bord)).some((e) => e.id === "oq3test" || e.inGroup?.id === "oq3test")).toBe(false);
    expect((await boardArchive(ann, bord)).some((e) => e.id === "oq3test")).toBe(true);
  });

  it("via de API", async () => {
    const item = await createRow(ann, bord, { title: "Via API", props: { [gp]: q4 } });
    await runTool(ann, "archive_item", { rowId: item.id });
    const a = (await runTool(ann, "list_archive", { boardId: bord })) as { entries: { id: string; from: { id: string } | null }[] };
    expect(a.entries.find((i) => i.id === item.id)?.from?.id).toBe(q4);
    const overall = (await runTool(ann, "list_archive", { kind: "item", query: "via api" })) as { entries: { id: string }[]; boards: { id: string }[] };
    expect(overall.entries.map((e) => e.id)).toEqual([item.id]);
    expect(overall.boards.some((b) => b.id === bord)).toBe(true);
    const month = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" }).slice(0, 7);
    expect(((await runTool(ann, "list_archive", { month })) as { entries: { id: string }[] }).entries.some((e) => e.id === item.id)).toBe(true);
    expect(((await runTool(ann, "list_archive", { month: "onbekend" })) as { entries: { id: string }[] }).entries.some((e) => e.id === item.id)).toBe(false);
    expect(((await runTool(ann, "unarchive_item", { rowId: item.id })) as { groupId: string }).groupId).toBe(q4);
  });
});
