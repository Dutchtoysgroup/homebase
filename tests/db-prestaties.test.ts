import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  automationFired,
  automationRuns,
  boardAutomations,
  notifications,
  pageLinks,
  pagePresence,
  pageVersions,
  pages,
  rowAssignees,
  sentLog,
  ssoTickets,
} from "@/db/schema";
import { batchPageAccess, breadcrumbPages, createPage, ensurePrivateSpace, getPageAccess, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { applyDocUpdate, pullDoc, serverHasNewUpdates } from "@/lib/docs";
import { compressVersionDoc, decompressVersionDoc, isCompressedVersionDoc } from "@/lib/doc-codec";
import { getBacklinks } from "@/lib/backlinks";
import { createDatabase, createRow, databaseScope, databaseScopes, getDatabase, saveSchema, updateRow } from "@/lib/databases";
import { setBoardApiBlocked } from "@/lib/api-access";
import { runViaApi } from "@/lib/api-scope";
import { runDatabaseMaintenance } from "@/lib/maintenance";
import { listVersions, versionContent } from "@/lib/versions";
import { writeContent } from "@/lib/api/content";
import { FRAGMENT, toBase64 } from "@/lib/yjs-text";

const stamp = Date.now();
let liv: CurrentUser, nikki: CurrentUser;
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({
  id: u.id,
  isAdmin: u.isAdmin,
  active: u.active,
  name: u.name,
  email: u.email,
});

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `perf-liv-${stamp}@test.local`, name: `Liv ${stamp}` }));
  nikki = cu(await upsertUserFromLogin({ entraOid: null, email: `perf-nikki-${stamp}@test.local`, name: `Nikki ${stamp}` }));
});

describe("database-prestaties, opslag en onderhoud (0051)", () => {
  it("heeft UNLOGGED page_presence, geen dubbele pagina-indexen en wel partiële/BRIN-indexen", async () => {
    const [pres] = await db.execute<{ relpersistence: string }>(sql`
      SELECT c.relpersistence::text AS relpersistence
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'app_homebase' AND c.relname = 'page_presence'`);
    expect(pres?.relpersistence).toBe("u");

    const idxs = await db.execute<{ indexname: string }>(sql`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'app_homebase'`);
    const names = new Set(idxs.map((i) => i.indexname));
    expect(names.has("pages_space_idx")).toBe(false);
    expect(names.has("pages_parent_idx")).toBe(false);
    expect(names.has("pages_space_tree_idx")).toBe(true);
    expect(names.has("pages_parent_active_idx")).toBe(true);
    expect(names.has("comments_open_threads_idx")).toBe(true);
    expect(names.has("board_automations_timed_idx")).toBe(true);
    expect(names.has("page_versions_created_brin")).toBe(true);
    expect(names.has("automation_runs_at_brin")).toBe(true);
    expect(names.has("sent_log_at_brin")).toBe(true);
  });

  it("comprimeert paginaversies merkbaar en leest ook oude ongecomprimeerde versies", async () => {
    const space = { spaceId: (await ensurePrivateSpace(liv)).id };
    const page = await createPage(liv, { ...space, title: "Groot verslag" });
    const bigText = Array.from({ length: 40 }, (_, i) => `Paragraaf ${i}: herhalende projectnotities voor EXIT Toys marketing en campagnes.`).join("\n\n");
    await writeContent(liv, page.id, { markdown: bigText, mode: "replace" });
    await writeContent(liv, page.id, { markdown: "Korte opvolger", mode: "replace" });

    const [ver] = await db.select({ id: pageVersions.id, doc: pageVersions.doc }).from(pageVersions).where(eq(pageVersions.pageId, page.id));
    expect(ver).toBeDefined();
    expect(isCompressedVersionDoc(ver.doc)).toBe(true);
    const raw = decompressVersionDoc(ver.doc);
    expect(ver.doc.byteLength).toBeLessThan(raw.byteLength * 0.6);
    expect(compressVersionDoc(raw).equals(ver.doc)).toBe(true);

    // Lezen via versionContent werkt met gecomprimeerde versie.
    const list = await listVersions(liv, page.id);
    expect((await versionContent(liv, list.versions[0].id)).markdown).toContain("Paragraaf 0");

    // En een oude (ongecomprimeerde) versie direct in de database blijft ook werken.
    await db.update(pageVersions).set({ doc: raw }).where(eq(pageVersions.id, ver.id));
    expect((await versionContent(liv, list.versions[0].id)).markdown).toContain("Paragraaf 39");
  });

  it("houdt doc_sv bij en herkent wanneer een client bij is of lokale bewerkingen vooruit heeft", async () => {
    const space = { spaceId: (await ensurePrivateSpace(liv)).id };
    const page = await createPage(liv, { ...space, title: "Statusvector" });
    const doc = new Y.Doc();
    const g = new Y.XmlElement("blockGroup");
    const c = new Y.XmlElement("blockContainer");
    const p = new Y.XmlElement("paragraph");
    p.insert(0, [new Y.XmlText("Eerste tekst")]);
    c.insert(0, [p]);
    g.insert(0, [c]);
    doc.getXmlFragment(FRAGMENT).insert(0, [g]);

    await applyDocUpdate(liv, page.id, toBase64(Y.encodeStateAsUpdate(doc)));
    const [row] = await db.select({ docSv: pages.docSv }).from(pages).where(eq(pages.id, page.id));
    expect(row?.docSv).not.toBeNull();
    expect(serverHasNewUpdates(row!.docSv!, toBase64(Y.encodeStateVector(doc)))).toBe(false);

    // Lokale onopgeslagen bewerking bij de client: server heeft nog steeds niets nieuws voor de client.
    p.insert(p.length, [new Y.XmlText(" en meer")]);
    expect(serverHasNewUpdates(row!.docSv!, toBase64(Y.encodeStateVector(doc)))).toBe(false);
    expect((await pullDoc(liv, page.id, toBase64(Y.encodeStateVector(doc)), true)).update).toBeNull();

    // Lege client mist wél de serverinhoud.
    const empty = new Y.Doc();
    expect(serverHasNewUpdates(row!.docSv!, toBase64(Y.encodeStateVector(empty)))).toBe(true);
    expect((await pullDoc(liv, page.id, toBase64(Y.encodeStateVector(empty)), false)).update).not.toBeNull();
    doc.destroy();
    empty.destroy();
  });

  it("houdt page_links en row_assignees automatisch synchroon bij toevoegen, aanpassen en verwijderen", async () => {
    const space = { spaceId: (await ensurePrivateSpace(liv)).id };
    const dbPage = await createDatabase(liv, space, { title: "Koppelingen" });
    const schema = (await getDatabase(liv, dbPage.id)).schema;
    await saveSchema(liv, dbPage.id, {
      ...schema,
      properties: [
        ...schema.properties,
        { id: "rel", name: "Relatie", type: "relation", relation: { databaseId: dbPage.id } },
        { id: "pers", name: "Eigenaar", type: "person" },
      ],
    });
    const a = await createRow(liv, dbPage.id, { title: "Doelrij" });
    const b = await createRow(liv, dbPage.id, { title: "Bronrij", props: { rel: [a.id], pers: [liv.id] } });

    expect(await db.select().from(pageLinks).where(and(eq(pageLinks.sourceId, b.id), eq(pageLinks.targetId, a.id)))).toHaveLength(1);
    expect((await getBacklinks(liv, a.id)).map((l) => l.id)).toEqual([b.id]);
    expect(await db.select().from(rowAssignees).where(eq(rowAssignees.rowId, b.id))).toEqual([{ rowId: b.id, userId: liv.id }]);

    // Relatie en persoon weghalen: beide indexen ruimen netjes op.
    await updateRow(liv, b.id, { props: { rel: [], pers: [] } });
    expect(await db.select().from(pageLinks).where(eq(pageLinks.sourceId, b.id))).toHaveLength(0);
    expect(await getBacklinks(liv, a.id)).toEqual([]);
    expect(await db.select().from(rowAssignees).where(eq(rowAssignees.rowId, b.id))).toHaveLength(0);
  });

  it("verbergt privétitels boven een gedeelde tak in het kruimelpad", async () => {
    const root = await createPage(nikki, { spaceId: (await ensurePrivateSpace(nikki)).id, title: "Privé" });
    const shared = await createPage(nikki, { parentId: root.id, title: "Team" });
    const folder = await createPage(nikki, { parentId: shared.id, title: "Campagnes" });
    const leaf = await createPage(nikki, { parentId: folder.id, title: "Zomer" });
    await sharePage(nikki, shared.id, liv.id, "read");
    expect(await breadcrumbPages(liv, await getPageAccess(liv, leaf.id))).toEqual([
      { id: root.id, title: "", visible: false },
      { id: shared.id, title: "Team", visible: true },
      { id: folder.id, title: "Campagnes", visible: true },
    ]);
    const own = await breadcrumbPages(nikki, await getPageAccess(nikki, leaf.id));
    expect(own.map(p => p.title)).toEqual(["Privé", "Team", "Campagnes"]);
  });

  it("batchPageAccess geeft dezelfde toegangsbeslissing als getPageAccess", async () => {
    const livSpace = (await ensurePrivateSpace(liv)).id;
    const nikkiSpace = (await ensurePrivateSpace(nikki)).id;
    const own = await createPage(liv, { spaceId: livSpace, title: "Eigen" });
    const shared = await createPage(nikki, { spaceId: nikkiSpace, title: "Gedeeld" });
    const secret = await createPage(nikki, { spaceId: nikkiSpace, title: "Geheim" });
    await sharePage(nikki, shared.id, liv.id, "comment");

    const child = await createPage(nikki, { spaceId: nikkiSpace, parentId: shared.id, title: "Onder gedeeld" });
    const other = await createPage(nikki, { spaceId: nikkiSpace, parentId: shared.id, title: "Ook gedeeld" });
    await sharePage(nikki, other.id, liv.id, "edit");
    const levels = await batchPageAccess(liv, [child.id, own.id, other.id, shared.id, secret.id, child.id]);
    expect(levels.size).toBe(4);
    expect(levels.get(child.id)).toBe("comment");
    expect(levels.get(other.id)).toBe("edit");
    expect(levels.get(own.id)).toBe("full");
    expect(levels.get(shared.id)).toBe("comment");
    expect(levels.has(secret.id)).toBe(false);
  });

  it("haalt alleen schema’s van toegankelijke borden op, ook bij delen, dubbele id’s en afscherming voor de API", async () => {
    const mine = { spaceId: (await ensurePrivateSpace(liv)).id };
    const theirs = { spaceId: (await ensurePrivateSpace(nikki)).id };
    const own = await createDatabase(liv, mine, { template: "bord" });
    const blocked = await createDatabase(liv, mine, { template: "bord" });
    const shared = await createDatabase(nikki, theirs);
    const secret = await createDatabase(nikki, theirs);
    const plain = await createPage(liv, { ...mine, title: "Geen database" });
    await sharePage(nikki, shared.id, liv.id, "comment");
    await setBoardApiBlocked(liv, blocked.id, true);
    const ids = [own.id, shared.id, blocked.id, secret.id, plain.id, shared.id];
    const scopes = await databaseScopes(liv, ids);
    expect(scopes.size).toBe(3);
    for (const id of [own.id, shared.id, blocked.id]) {
      expect(scopes.get(id)).toEqual(await databaseScope(liv, id));
    }
    expect(await databaseScopes({ ...liv, active: false }, ids)).toEqual(new Map());
    const api = await runViaApi(() => databaseScopes(liv, ids, { raw: true }));
    expect([...api.keys()].sort()).toEqual([own.id, shared.id].sort());
    expect(api.get(shared.id)?.level).toBe("comment");
  });

  it("runDatabaseMaintenance ruimt oude logs, aanwezigheid, verlopen tickets en oude gelezen meldingen op maar behoudt bewaarde en ongelezen meldingen", async () => {
    const space = { spaceId: (await ensurePrivateSpace(liv)).id };
    const page = await createPage(liv, { ...space, title: "Onderhoud" });
    const old200d = new Date(Date.now() - 200 * 86_400_000);
    const old450d = new Date(Date.now() - 450 * 86_400_000);
    const old2h = new Date(Date.now() - 2 * 3600_000);

    await db.insert(pagePresence).values({ pageId: page.id, userId: liv.id, editing: false, seenAt: old2h }).onConflictDoNothing();
    await db.insert(sentLog).values({ userId: liv.id, key: `maint-old-${stamp}`, at: old200d });
    await db.insert(ssoTickets).values({ jti: `maint-jti-${stamp}`, expiresAt: old200d });

    const [auto] = await db
      .insert(boardAutomations)
      .values({ pageId: page.id, name: "Test", trigger: { type: "itemCreated" }, actions: [], createdBy: liv.id })
      .returning({ id: boardAutomations.id });
    await db.insert(automationRuns).values({ automationId: auto.id, status: "ok", message: "oud", at: old200d });
    await db.insert(automationFired).values({ automationId: auto.id, key: `k-${stamp}`, at: old450d });

    const [oldRead] = await db
      .insert(notifications)
      .values({ userId: liv.id, actorId: nikki.id, kind: "mention", pageId: page.id, createdAt: old200d, readAt: old200d })
      .returning({ id: notifications.id });
    const [oldSaved] = await db
      .insert(notifications)
      .values({ userId: liv.id, actorId: nikki.id, kind: "mention", pageId: page.id, createdAt: old200d, readAt: old200d, savedAt: old200d })
      .returning({ id: notifications.id });
    const [oldUnread] = await db
      .insert(notifications)
      .values({ userId: liv.id, actorId: nikki.id, kind: "mention", pageId: page.id, createdAt: old200d })
      .returning({ id: notifications.id });

    const summary = await runDatabaseMaintenance();
    expect(summary.skipped).toBe(false);
    expect(summary.automationRuns).toBeGreaterThanOrEqual(1);
    expect(summary.automationFired).toBeGreaterThanOrEqual(1);
    expect(summary.sentLog).toBeGreaterThanOrEqual(1);
    expect(summary.presence).toBeGreaterThanOrEqual(1);
    expect(summary.notifications).toBeGreaterThanOrEqual(1);
    expect(summary.authTokens).toBeGreaterThanOrEqual(1);

    // Oude gelezen melding is weg; bewaarde en ongelezen meldingen zijn behouden.
    expect(await db.select({ id: notifications.id }).from(notifications).where(eq(notifications.id, oldRead.id))).toHaveLength(0);
    expect(await db.select({ id: notifications.id }).from(notifications).where(eq(notifications.id, oldSaved.id))).toHaveLength(1);
    expect(await db.select({ id: notifications.id }).from(notifications).where(eq(notifications.id, oldUnread.id))).toHaveLength(1);
  });
});
