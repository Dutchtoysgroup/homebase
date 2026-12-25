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

let fay: CurrentUser, nikita: CurrentUser, sam: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: null, email: `m-fay-${stamp}@test.local`, name: `Fay ${stamp}` }));
  nikita = cu(await upsertUserFromLogin({ entraOid: null, email: `m-nikita-${stamp}@test.local`, name: `Nikita ${stamp}` }));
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
    const shared = await createPage(fay, { ...(await priv(fay)), title: "Plan" });
    await sharePage(fay, shared.id, nikita.id, "edit");
    expect((await listNotifications(nikita)).some((n) => n.kind === "share" && n.pageId === shared.id)).toBe(true);

    await applyDocUpdate(fay, shared.id, await mentionUpdate(nikita.id, "Nikita"));
    const mentions = (await listNotifications(nikita)).filter((n) => n.kind === "mention" && n.pageId === shared.id);
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({ pageTitle: "Plan", read: false });

    // Sam kan de pagina niet openen: noemen geeft geen melding.
    await applyDocUpdate(fay, shared.id, await mentionUpdate(sam.id, "Sam"));
    expect((await listNotifications(sam)).some((n) => n.kind === "mention")).toBe(false);
  });

  it("toont bij @ alleen mensen die de pagina kunnen openen", async () => {
    const page = await createPage(fay, { ...(await priv(fay)), title: "Privé" });
    expect((await mentionTargets(fay, "", page.id)).people).toEqual([]);
    await sharePage(fay, page.id, nikita.id, "read");
    const people = (await mentionTargets(fay, String(stamp), page.id)).people.map((p) => p.id);
    expect(people).toContain(nikita.id);
    expect(people).not.toContain(sam.id);
    expect(people).not.toContain(fay.id);
    const taak = await mentionTargets(fay, String(stamp), page.id, { anyone: true });
    expect(taak.people.map((p) => p.id)).toEqual(expect.arrayContaining([fay.id, nikita.id, sam.id]));
    expect(taak.teams).toEqual([]);
    await expect(mentionTargets(sam, String(stamp), page.id, { anyone: true })).rejects.toThrow();
    await expect(mentionTargets(sam, String(stamp), page.id)).rejects.toThrow();
  });

  it("meldt toevoegen aan een ruimte en aan een persoonsveld, en markeert gelezen", async () => {
    const space = await createSharedSpace(fay, `Team ${stamp}`);
    await setSharedSpaceMember(fay, space.id, sam.id, "edit");
    expect((await listNotifications(sam)).some((n) => n.kind === "space" && n.spaceId === space.id)).toBe(true);

    const database = await createDatabase(fay, { spaceId: space.id }, { template: "taken", title: "Taken" });
    const data = await getDatabase(fay, database.id);
    const person = data.schema.properties.find((p) => p.type === "person")!;
    const row = await createRow(fay, database.id, { title: "Bellen", props: { [person.id]: [sam.id] } });
    expect((await listNotifications(sam)).some((n) => n.kind === "assigned" && n.pageId === row.id)).toBe(true);
    // Nogmaals opslaan zonder nieuwe persoon: geen tweede melding.
    await updateRow(fay, row.id, { props: { [person.id]: [sam.id] } });
    expect((await listNotifications(sam)).filter((n) => n.kind === "assigned" && n.pageId === row.id)).toHaveLength(1);

    expect(await unreadCount(sam)).toBeGreaterThan(0);
    await markRead(sam);
    expect(await unreadCount(sam)).toBe(0);
  });

  it("geeft geen melding voor je eigen actie", async () => {
    const page = await createPage(fay, { ...(await priv(fay)), title: "Zelf" });
    await applyDocUpdate(fay, page.id, await mentionUpdate(fay.id, "Fay"));
    expect((await listNotifications(fay)).some((n) => n.kind === "mention" && n.pageId === page.id)).toBe(false);
  });

  it("meldt een gezamenlijke toewijzing alleen aan de andere lezers van het bord", async () => {
    const board = await createDatabase(fay, await priv(fay), { template: "bord", title: "Toewijzen" });
    await sharePage(fay, board.id, nikita.id, "read");
    const person = (await getDatabase(fay, board.id)).schema.properties.find(p => p.type === "person")!;
    const row = await createRow(fay, board.id, { title: "Overleg", props: { [person.id]: [fay.id] } });
    await updateRow(fay, row.id, { props: { [person.id]: [fay.id, nikita.id, sam.id] } });
    const notified = async (viewer: CurrentUser) =>
      (await listNotifications(viewer)).some(n => n.kind === "assigned" && n.pageId === row.id);
    expect(await notified(fay)).toBe(false);
    expect(await notified(nikita)).toBe(true);
    expect(await notified(sam)).toBe(false);
  });
});

describe("databases: nieuwe velden, relaties, slot en verwijderde rijen", () => {
  it("geeft rijen een oplopend ID, ook bestaande rijen bij een nieuw ID-veld", async () => {
    const database = await createDatabase(fay, await priv(fay), { template: "leeg", title: "IDs" });
    const a = await createRow(fay, database.id, { title: "A" });
    const b = await createRow(fay, database.id, { title: "B" });
    const schema = (await getDatabase(fay, database.id)).schema;
    await saveSchema(fay, database.id, { ...schema, properties: [...schema.properties, { id: "pid", name: "ID", type: "id", idPrefix: "T" }] } satisfies DbSchema);
    const c = await createRow(fay, database.id, { title: "C", props: { pid: 999 } });
    const rows = (await getDatabase(fay, database.id)).rows;
    expect(rows.find((r) => r.id === a.id)?.props.pid).toBe(1);
    expect(rows.find((r) => r.id === b.id)?.props.pid).toBe(2);
    expect(rows.find((r) => r.id === c.id)?.props.pid).toBe(3); // zelf invullen kan niet
  });

  it("nummert meerdere ID-velden ook bij gelijktijdige invoer door na een verwijdering", async () => {
    const { id } = await createDatabase(fay, await priv(fay), { template: "leeg", title: "Nummering" });
    const { schema } = await getDatabase(fay, id);
    await saveSchema(fay, id, { ...schema, properties: [
      ...schema.properties, { id: "pid", name: "Nummer", type: "id" }, { id: "sid", name: "Volgnummer", type: "id" },
    ] });
    const first = await createRow(fay, id, { title: "Eerste" });
    await deleteRow(fay, first.id);
    const rows = await Promise.all(Array.from({ length: 5 }, (_, i) => createRow(fay, id, { title: String(i) })));
    for (const key of ["pid", "sid"]) expect(rows.map(r => r.props[key]).sort()).toEqual([2, 3, 4, 5, 6]);
    expect(rows.map(r => r.position).sort()).toEqual([2, 3, 4, 5, 6]);
  });

  it("koppelt alleen rijen uit de gekoppelde database, en laadt die voor titels", async () => {
    const projects = await createDatabase(fay, await priv(fay), { template: "leeg", title: "Projecten" });
    const site = await createRow(fay, projects.id, { title: "Website" });
    const tasks = await createDatabase(fay, await priv(fay), { template: "leeg", title: "Taken" });
    const schema = (await getDatabase(fay, tasks.id)).schema;
    await saveSchema(fay, tasks.id, { ...schema, properties: [...schema.properties, { id: "rel", name: "Project", type: "relation", relation: { databaseId: projects.id } }] });
    const other = await createRow(fay, tasks.id, { title: "Niet uit projecten" });
    const row = await createRow(fay, tasks.id, { title: "Logo", props: { rel: [site.id, other.id] } });
    const data = await getDatabase(fay, tasks.id);
    expect(data.rows.find((r) => r.id === row.id)?.props.rel).toEqual([site.id]);
    expect(data.related[projects.id]?.rows.map((r) => r.title)).toContain("Website");
    // Nikita kan de projecten niet lezen: een relatie ernaar mag ze niet maken.
    const hers = await createDatabase(nikita, await priv(nikita), { template: "leeg", title: "Van Nikita" });
    const hs = (await getDatabase(nikita, hers.id)).schema;
    await expect(saveSchema(nikita, hers.id, { ...hs, properties: [...hs.properties, { id: "r", name: "P", type: "relation", relation: { databaseId: projects.id } }] })).rejects.toBeInstanceOf(AccessError);
  });

  it("laat bij een vergrendelde database alleen wie volledige toegang heeft de velden aanpassen", async () => {
    const space = await createSharedSpace(fay, `Slot ${stamp}`);
    await setSharedSpaceMember(fay, space.id, nikita.id, "edit");
    const database = await createDatabase(fay, { spaceId: space.id }, { template: "leeg", title: "Slot" });
    const schema = (await getDatabase(fay, database.id)).schema;
    await saveSchema(fay, database.id, { ...schema, locked: true });
    const forNikita = await getDatabase(nikita, database.id);
    expect(forNikita).toMatchObject({ canEdit: true, canEditSchema: false, canManage: false });
    await expect(saveSchema(nikita, database.id, { ...forNikita.schema, properties: [] })).rejects.toBeInstanceOf(AccessError);
    await expect(saveSchema(nikita, database.id, { ...forNikita.schema, locked: false })).rejects.toBeInstanceOf(AccessError);
    // Rijen bewerken kan wel.
    await expect(createRow(nikita, database.id, { title: "Mag wel" })).resolves.toBeTruthy();
  });

  it("zet een verwijderde rij terug", async () => {
    const database = await createDatabase(fay, await priv(fay), { template: "leeg", title: "Prullenbak" });
    const row = await createRow(fay, database.id, { title: "Weg" });
    await deleteRow(fay, row.id);
    expect((await deletedRows(fay, database.id)).map((r) => r.id)).toContain(row.id);
    await restoreRow(fay, row.id);
    expect((await getDatabase(fay, database.id)).rows.map((r) => r.id)).toContain(row.id);
  });
});
