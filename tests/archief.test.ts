import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getBoardArchive, getDatabase } from "@/lib/databases";
import { archiveRow, setGroupArchived, unarchiveRow } from "@/lib/archive";
import { listArchive } from "@/lib/archive-list";
import { setBoardRule } from "@/lib/boards";
import { setBoardArchived } from "@/lib/board-owner";
import { runTool } from "@/lib/api/tools";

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
    const a = await getBoardArchive(ann, bord);
    const bin = a.groups.find((g) => g.bin)!;
    expect(bin.items).toHaveLength(1);
    expect(bin.items[0]).toMatchObject({ id: item.id, title: "Black Friday", archivedBy: "Bob", from: { id: q1 } });
    expect(bin.items[0]!.archivedAt).toBeTruthy();
    expect(a.canEdit).toBe(true);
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
    const a = await getBoardArchive(ann, bord);
    const groep = a.groups.find((g) => g.id === q3)!;
    expect(groep).toMatchObject({ bin: false, name: "Q3 2026" });
    expect(groep.items.map((i) => i.id)).toEqual([oud.id]);
    expect(a.groups.find((g) => g.bin)!.items.some((i) => i.id === los.id)).toBe(true);
  });

  it("het overkoepelende archief toont items, groepen en gearchiveerde borden die jij kunt zien", async () => {
    const all = await listArchive(bob);
    const b = all.boards.find((x) => x.id === bord)!;
    expect(b.title).toBe("Campagnes");
    expect(b.groups.some((g) => !g.bin && g.name === "Q3 2026")).toBe(true);
    // Een gearchiveerd bord staat er ook.
    const ander = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Oud bord", template: "bord" })).id;
    await setBoardArchived(ann, ander, true);
    expect((await listArchive(ann)).archivedBoards.some((x) => x.id === ander)).toBe(true);
    expect((await listArchive(bob)).archivedBoards.some((x) => x.id === ander)).toBe(false);
  });

  it("afgeschermde groepen zie je ook in het archief niet", async () => {
    await setBoardRule(ann, bord, { targetType: "group", targetId: "oq3test", viewers: [ann.id], editors: null });
    expect((await getBoardArchive(bob, bord)).groups.some((g) => g.id === "oq3test")).toBe(false);
    expect((await getBoardArchive(ann, bord)).groups.some((g) => g.id === "oq3test")).toBe(true);
  });

  it("via de API", async () => {
    const item = await createRow(ann, bord, { title: "Via API", props: { [gp]: q4 } });
    await runTool(ann, "archive_item", { rowId: item.id });
    const a = (await runTool(ann, "list_archive", { boardId: bord })) as { groups: { bin: boolean; items: { id: string; from: { id: string } | null }[] }[] };
    expect(a.groups.find((g) => g.bin)!.items.find((i) => i.id === item.id)?.from?.id).toBe(q4);
    const overall = (await runTool(ann, "list_archive", {})) as { boards: { id: string }[]; archivedBoards: unknown[] };
    expect(overall.boards.some((b) => b.id === bord)).toBe(true);
    expect(((await runTool(ann, "unarchive_item", { rowId: item.id })) as { groupId: string }).groupId).toBe(q4);
  });
});
