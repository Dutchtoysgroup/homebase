import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pages, users } from "@/db/schema";
import { createPage, ensurePrivateSpace, getPageAccess, sharePage, sharePageWithTeam, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, myTasks } from "@/lib/databases";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { boardOwnerInfo, ownerCandidates, runStaleBoardCheck, setBoardArchived, setBoardOwner, keepBoard } from "@/lib/board-owner";
import { listBoards } from "@/lib/board-list";
import { runTool } from "@/lib/api/tools";

/** R40: bordeigenaar, de vraag "Archiveren?" na 90 dagen, en archiveren. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `own-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, cas: CurrentUser, dirk: CurrentUser, team: string, board: string;

beforeAll(async () => {
  [ann, bob, cas, dirk] = await Promise.all([cu("Ann"), cu("Bob"), cu("Cas"), cu("Dirk")]);
  team = (await createSharedSpace(ann, `Eigenaar ${stamp}`)).id;
  await setSharedSpaceMember(ann, team, bob.id, "edit");
  await setSharedSpaceMember(ann, team, cas.id, "read");
  board = (await createDatabase(bob, { spaceId: team }, { title: "Acties", template: "bord" })).id;
  const schema = (await getDatabase(bob, board)).schema;
  const eigenaar = schema.properties.find((p) => p.type === "person")!;
  await createRow(bob, board, { title: "Flyer", props: { [eigenaar.id]: [bob.id] } });
});

describe("bordeigenaar", () => {
  it("de maker is eigenaar; alleen wie het bord mag bewerken kan eigenaar worden", async () => {
    const info = await boardOwnerInfo(cas, board);
    expect(info.ownerId).toBe(bob.id);
    expect(info.canManage).toBe(false);
    expect((await boardOwnerInfo(bob, board)).canManage).toBe(true);
    // Ann is teamlead (volledige toegang), dus mag het ook.
    expect((await boardOwnerInfo(ann, board)).canManage).toBe(true);
    const names = (await ownerCandidates(bob, board)).map((p) => p.id);
    expect(names).toContain(ann.id);
    expect(names).not.toContain(cas.id);
    await expect(setBoardOwner(cas, board, cas.id)).rejects.toThrow(/eigenaar/);
    await expect(setBoardOwner(bob, board, cas.id)).rejects.toThrow(/niet bewerken/);
    await expect(setBoardOwner(bob, board, dirk.id)).rejects.toThrow(/niet bewerken/);
  });

  it("een gedeeld teambord gebruikt dezelfde bewerkrechten als de pagina, ook via een bovenliggende pagina", async () => {
    const parent = await createPage(ann, { spaceId: (await ensurePrivateSpace(ann)).id });
    const nested = (await createDatabase(ann, { parentId: parent.id }, { title: "Test", template: "bord" })).id;
    const former = await cu("Oud");
    await sharePageWithTeam(ann, parent.id, team, "comment");
    await sharePage(ann, parent.id, bob.id, "edit");
    await sharePage(ann, nested, dirk.id, "edit");
    await sharePage(ann, nested, former.id, "edit");
    await db.update(users).set({ active: false }).where(eq(users.id, former.id));
    const candidates = () => ownerCandidates(ann, nested).then((rows) => rows.map((r) => r.id));
    expect(await candidates()).toEqual([ann.id, bob.id, dirk.id]);
    await sharePageWithTeam(ann, parent.id, team, "edit");
    expect((await getPageAccess(cas, nested)).level).toBe("edit");
    expect(await candidates()).toEqual([ann.id, bob.id, cas.id, dirk.id]);
  });

  it("eigenaar overdragen geeft een melding, en staat op Borden", async () => {
    await setBoardOwner(bob, board, ann.id);
    const [n] = await db.select().from(notifications).where(and(eq(notifications.userId, ann.id), eq(notifications.kind, "boardOwner")));
    expect(n?.pageId).toBe(board);
    const b = (await listBoards(bob)).flatMap((s) => s.boards).find((x) => x.id === board)!;
    expect(b.ownerName).toBe("Ann");
    // Bob is geen eigenaar meer, maar mag als lid met bewerkrecht niet beheren.
    expect((await boardOwnerInfo(bob, board)).canManage).toBe(false);
    await setBoardOwner(ann, board, bob.id);
  });
});

describe("stille borden en archiveren", () => {
  it("een oud bord met een pas bijgewerkt item is niet stil, een inactieve eigenaar krijgt geen melding", async () => {
    const old = new Date(Date.now() - 105 * 86_400_000);
    const fresh = (await createDatabase(ann, { spaceId: team }, { template: "bord" })).id;
    const former = await cu("Inactief");
    const quiet = (await createDatabase(former, { spaceId: (await ensurePrivateSpace(former)).id }, { template: "bord" })).id;
    await createRow(ann, fresh, { title: "Recent" });
    await db.update(pages).set({ updatedAt: old }).where(eq(pages.id, fresh));
    await db.update(pages).set({ updatedAt: old }).where(eq(pages.id, quiet));
    await db.update(users).set({ active: false }).where(eq(users.id, former.id));
    expect((await boardOwnerInfo(ann, fresh)).stale).toBe(false);
    await runStaleBoardCheck();
    const [active] = await db.select().from(pages).where(eq(pages.id, fresh));
    expect(active.staleNotifiedAt).toBeNull();
    const [inactive] = await db.select().from(pages).where(eq(pages.id, quiet));
    expect(inactive.staleNotifiedAt).not.toBeNull();
    expect(await db.select().from(notifications).where(eq(notifications.pageId, quiet))).toHaveLength(0);
  });

  it("na 90 dagen stilte één keer de vraag Archiveren?, pas opnieuw na een nieuwe wijziging", async () => {
    const old = new Date(Date.now() - 100 * 86_400_000);
    await db.update(pages).set({ updatedAt: old }).where(eq(pages.id, board));
    await db.update(pages).set({ updatedAt: old }).where(eq(pages.parentId, board));
    expect((await boardOwnerInfo(bob, board)).stale).toBe(true);
    await runStaleBoardCheck();
    await runStaleBoardCheck();
    const asked = await db.select().from(notifications).where(and(eq(notifications.userId, bob.id), eq(notifications.kind, "staleBoard"), eq(notifications.pageId, board)));
    expect(asked).toHaveLength(1);
    expect((asked[0]!.details as { days: number }).days).toBeGreaterThanOrEqual(99);

    // "Nog in gebruik": de balk verdwijnt niet vanzelf, maar de vraag komt niet terug.
    await keepBoard(bob, board);
    await runStaleBoardCheck();
    expect(await db.select().from(notifications).where(and(eq(notifications.kind, "staleBoard"), eq(notifications.pageId, board)))).toHaveLength(1);
  });

  it("archiveren: uit Mijn werk, onder Gearchiveerd, en terug te zetten", async () => {
    expect((await myTasks(bob)).some((t) => t.title === "Flyer")).toBe(true);
    await expect(setBoardArchived(cas, board, true)).rejects.toThrow();
    await setBoardArchived(bob, board, true);
    const info = await boardOwnerInfo(bob, board);
    expect(info.archivedAt).not.toBeNull();
    expect(info.stale).toBe(false);
    expect((await myTasks(bob)).some((t) => t.title === "Flyer")).toBe(false);
    const viaApi = (await runTool(bob, "list_boards", { archived: true })) as { boards: { id: string }[] }[];
    expect(viaApi.flatMap((s) => s.boards).map((b) => b.id)).toContain(board);
    const normal = (await runTool(bob, "list_boards", {})) as { boards: { id: string }[] }[];
    expect(normal.flatMap((s) => s.boards).map((b) => b.id)).not.toContain(board);
    // Gearchiveerd: geen vraag meer.
    await db.update(pages).set({ staleNotifiedAt: null }).where(eq(pages.id, board));
    await runStaleBoardCheck();
    expect(await db.select().from(notifications).where(and(eq(notifications.kind, "staleBoard"), eq(notifications.pageId, board)))).toHaveLength(1);

    const back = (await runTool(ann, "archive_board", { boardId: board, archived: false })) as { archivedAt: string | null };
    expect(back.archivedAt).toBeNull();
    expect((await myTasks(bob)).some((t) => t.title === "Flyer")).toBe(true);
  });
});
