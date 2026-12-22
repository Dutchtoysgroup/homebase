import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createPage, ensurePrivateSpace, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { applyDocUpdate } from "@/lib/docs";
import { createDatabase, createRow, deletedRows, deleteRow, getDatabase, restoreRow, saveSchema, updateRow } from "@/lib/databases";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { listNotifications, markRead, unreadCount } from "@/lib/notifications";
import { mentionTargets } from "@/lib/search";
import { FRAGMENT, toBase64 } from "@/lib/yjs-text";
import type { DbSchema } from "@/lib/db-model";

let liv: CurrentUser, nikki: CurrentUser, sam: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `m-liv-${stamp}@test.local`, name: `Liv ${stamp}` }));
  nikki = cu(await upsertUserFromLogin({ entraOid: null, email: `m-nikki-${stamp}@test.local`, name: `Nikki ${stamp}` }));
  sam = cu(await upsertUserFromLogin({ entraOid: null, email: `m-sam-${stamp}@test.local`, name: `Sam ${stamp}` }));
});

const priv = async (u: CurrentUser) => ({ spaceId: (await ensurePrivateSpace(u)).id });

/** Een Yjs-update die een alinea met een @-vermelding toevoegt, zoals de editor doet. */
async function mentionUpdate(personId: string, label: string) {
  const { ServerBlockNoteEditor } = await import("@blocknote/server-util");
  const { getDocument } = await import("@blocknote/server-util/dom");
  const { editorSchema } = await import("@/components/editor/schema");
  const ed = ServerBlockNoteEditor.create({ schema: editorSchema }, getDocument());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const doc = ed.blocksToYDoc([{ type: "paragraph", content: ["Hoi ", { type: "mention", props: { kind: "person", targetId: personId, label } }] }] as any, FRAGMENT);
  return toBase64(Y.encodeStateAsUpdate(doc));
}

describe("@-vermelden en meldingen", () => {
  it("geeft een melding aan wie je noemt op een gedeelde pagina, en niet op een privé-pagina", async () => {
    const shared = await createPage(liv, { ...(await priv(liv)), title: "Plan" });
    await sharePage(liv, shared.id, nikki.id, "edit");
    expect((await listNotifications(nikki)).some((n) => n.kind === "share" && n.pageId === shared.id)).toBe(true);

    await applyDocUpdate(liv, shared.id, await mentionUpdate(nikki.id, "Nikki"));
    const mentions = (await listNotifications(nikki)).filter((n) => n.kind === "mention" && n.pageId === shared.id);
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({ pageTitle: "Plan", read: false });

    // Sam kan de pagina niet openen: noemen geeft geen melding.
    await applyDocUpdate(liv, shared.id, await mentionUpdate(sam.id, "Sam"));
    expect((await listNotifications(sam)).some((n) => n.kind === "mention")).toBe(false);
  });

  it("toont bij @ alleen mensen die de pagina kunnen openen", async () => {
    const page = await createPage(liv, { ...(await priv(liv)), title: "Privé" });
    expect((await mentionTargets(liv, "", page.id)).people).toEqual([]);
    await sharePage(liv, page.id, nikki.id, "read");
    const people = (await mentionTargets(liv, String(stamp), page.id)).people.map((p) => p.id);
    expect(people).toContain(nikki.id);
    expect(people).not.toContain(sam.id);
    expect(people).not.toContain(liv.id);
    const taak = await mentionTargets(liv, String(stamp), page.id, { anyone: true });
    expect(taak.people.map((p) => p.id)).toEqual(expect.arrayContaining([liv.id, nikki.id, sam.id]));
    expect(taak.teams).toEqual([]);
    await expect(mentionTargets(sam, String(stamp), page.id, { anyone: true })).rejects.toThrow();
    await expect(mentionTargets(sam, String(stamp), page.id)).rejects.toThrow();
  });

  it("meldt toevoegen aan een ruimte en aan een persoonsveld, en markeert gelezen", async () => {
    const space = await createSharedSpace(liv, `Team ${stamp}`);
    await setSharedSpaceMember(liv, space.id, sam.id, "edit");
    expect((await listNotifications(sam)).some((n) => n.kind === "space" && n.spaceId === space.id)).toBe(true);

    const database = await createDatabase(liv, { spaceId: space.id }, { template: "taken", title: "Taken" });
    const data = await getDatabase(liv, database.id);
    const person = data.schema.properties.find((p) => p.type === "person")!;
    const row = await createRow(liv, database.id, { title: "Bellen", props: { [person.id]: [sam.id] } });
    expect((await listNotifications(sam)).some((n) => n.kind === "assigned" && n.pageId === row.id)).toBe(true);
    // Nogmaals opslaan zonder nieuwe persoon: geen tweede melding.
    await updateRow(liv, row.id, { props: { [person.id]: [sam.id] } });
    expect((await listNotifications(sam)).filter((n) => n.kind === "assigned" && n.pageId === row.id)).toHaveLength(1);

    expect(await unreadCount(sam)).toBeGreaterThan(0);
    await markRead(sam);
    expect(await unreadCount(sam)).toBe(0);
  });

  it("geeft geen melding voor je eigen actie", async () => {
    const page = await createPage(liv, { ...(await priv(liv)), title: "Zelf" });
    await applyDocUpdate(liv, page.id, await mentionUpdate(liv.id, "Liv"));
    expect((await listNotifications(liv)).some((n) => n.kind === "mention" && n.pageId === page.id)).toBe(false);
  });

  it("meldt een gezamenlijke toewijzing alleen aan de andere lezers van het bord", async () => {
    const board = await createDatabase(liv, await priv(liv), { template: "bord", title: "Toewijzen" });
    await sharePage(liv, board.id, nikki.id, "read");
    const person = (await getDatabase(liv, board.id)).schema.properties.find(p => p.type === "person")!;
    const row = await createRow(liv, board.id, { title: "Overleg", props: { [person.id]: [liv.id] } });
    await updateRow(liv, row.id, { props: { [person.id]: [liv.id, nikki.id, sam.id] } });
    const notified = async (viewer: CurrentUser) =>
      (await listNotifications(viewer)).some(n => n.kind === "assigned" && n.pageId === row.id);
    expect(await notified(liv)).toBe(false);
    expect(await notified(nikki)).toBe(true);
    expect(await notified(sam)).toBe(false);
  });
});

describe("databases: nieuwe velden, relaties, slot en verwijderde rijen", () => {
  it("geeft rijen een oplopend ID, ook bestaande rijen bij een nieuw ID-veld", async () => {
    const database = await createDatabase(liv, await priv(liv), { template: "leeg", title: "IDs" });
    const a = await createRow(liv, database.id, { title: "A" });
    const b = await createRow(liv, database.id, { title: "B" });
    const schema = (await getDatabase(liv, database.id)).schema;
    await saveSchema(liv, database.id, { ...schema, properties: [...schema.properties, { id: "pid", name: "ID", type: "id", idPrefix: "T" }] } satisfies DbSchema);
    const c = await createRow(liv, database.id, { title: "C", props: { pid: 999 } });
    const rows = (await getDatabase(liv, database.id)).rows;
    expect(rows.find((r) => r.id === a.id)?.props.pid).toBe(1);
    expect(rows.find((r) => r.id === b.id)?.props.pid).toBe(2);
    expect(rows.find((r) => r.id === c.id)?.props.pid).toBe(3); // zelf invullen kan niet
  });

  it("nummert meerdere ID-velden ook bij gelijktijdige invoer door na een verwijdering", async () => {
    const { id } = await createDatabase(liv, await priv(liv), { template: "leeg", title: "Nummering" });
    const { schema } = await getDatabase(liv, id);
    await saveSchema(liv, id, { ...schema, properties: [
      ...schema.properties, { id: "pid", name: "Nummer", type: "id" }, { id: "sid", name: "Volgnummer", type: "id" },
    ] });
    const first = await createRow(liv, id, { title: "Eerste" });
    await deleteRow(liv, first.id);
    const rows = await Promise.all(Array.from({ length: 5 }, (_, i) => createRow(liv, id, { title: String(i) })));
    for (const key of ["pid", "sid"]) expect(rows.map(r => r.props[key]).sort()).toEqual([2, 3, 4, 5, 6]);
    expect(rows.map(r => r.position).sort()).toEqual([2, 3, 4, 5, 6]);
  });

  it("koppelt alleen rijen uit de gekoppelde database, en laadt die voor titels", async () => {
    const projects = await createDatabase(liv, await priv(liv), { template: "leeg", title: "Projecten" });
    const site = await createRow(liv, projects.id, { title: "Website" });
    const tasks = await createDatabase(liv, await priv(liv), { template: "leeg", title: "Taken" });
    const schema = (await getDatabase(liv, tasks.id)).schema;
    await saveSchema(liv, tasks.id, { ...schema, properties: [...schema.properties, { id: "rel", name: "Project", type: "relation", relation: { databaseId: projects.id } }] });
    const other = await createRow(liv, tasks.id, { title: "Niet uit projecten" });
    const row = await createRow(liv, tasks.id, { title: "Logo", props: { rel: [site.id, other.id] } });
    const data = await getDatabase(liv, tasks.id);
    expect(data.rows.find((r) => r.id === row.id)?.props.rel).toEqual([site.id]);
    expect(data.related[projects.id]?.rows.map((r) => r.title)).toContain("Website");
    // Nikki kan de projecten niet lezen: een relatie ernaar mag ze niet maken.
    const hers = await createDatabase(nikki, await priv(nikki), { template: "leeg", title: "Van Nikki" });
    const hs = (await getDatabase(nikki, hers.id)).schema;
    await expect(saveSchema(nikki, hers.id, { ...hs, properties: [...hs.properties, { id: "r", name: "P", type: "relation", relation: { databaseId: projects.id } }] })).rejects.toBeInstanceOf(AccessError);
  });

  it("laat bij een vergrendelde database alleen wie volledige toegang heeft de velden aanpassen", async () => {
    const space = await createSharedSpace(liv, `Slot ${stamp}`);
    await setSharedSpaceMember(liv, space.id, nikki.id, "edit");
    const database = await createDatabase(liv, { spaceId: space.id }, { template: "leeg", title: "Slot" });
    const schema = (await getDatabase(liv, database.id)).schema;
    await saveSchema(liv, database.id, { ...schema, locked: true });
    const forNikki = await getDatabase(nikki, database.id);
    expect(forNikki).toMatchObject({ canEdit: true, canEditSchema: false, canManage: false });
    await expect(saveSchema(nikki, database.id, { ...forNikki.schema, properties: [] })).rejects.toBeInstanceOf(AccessError);
    await expect(saveSchema(nikki, database.id, { ...forNikki.schema, locked: false })).rejects.toBeInstanceOf(AccessError);
    // Rijen bewerken kan wel.
    await expect(createRow(nikki, database.id, { title: "Mag wel" })).resolves.toBeTruthy();
  });

  it("zet een verwijderde rij terug", async () => {
    const database = await createDatabase(liv, await priv(liv), { template: "leeg", title: "Prullenbak" });
    const row = await createRow(liv, database.id, { title: "Weg" });
    await deleteRow(liv, row.id);
    expect((await deletedRows(liv, database.id)).map((r) => r.id)).toContain(row.id);
    await restoreRow(liv, row.id);
    expect((await getDatabase(liv, database.id)).rows.map((r) => r.id)).toContain(row.id);
  });
});
