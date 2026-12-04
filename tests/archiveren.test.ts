import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { archiveRow, setGroupArchived, unarchiveRow } from "@/lib/archive";
import { runTool } from "@/lib/api/tools";
import { describeAction } from "@/lib/automation-model";

/** R21: archiveren van items en groepen, met één klik terug. */

const stamp = Date.now();
let ann: CurrentUser, lezer: CurrentUser, bord: string, gp: string, eerste: string;

beforeAll(async () => {
  const mk = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `arch-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  [ann, lezer] = await Promise.all([mk("Ann"), mk("Lezer")]);
  bord = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ann, bord, lezer.id, "read");
  const s = (await getDatabase(ann, bord)).schema;
  gp = s.board!.groupProperty;
  eerste = s.properties.find((p) => p.id === gp)!.options![0].id;
});

const groups = async () => (await getDatabase(ann, bord)).schema.properties.find((p) => p.id === gp)!.options!;

describe("archiveren", () => {
  it("een item archiveren maakt zo nodig een archiefgroep, en terugzetten zet het terug", async () => {
    const item = await createRow(ann, bord, { title: "Banner", props: { [gp]: eerste } });
    const r = await archiveRow(ann, item.id);
    expect(r.previousGroupId).toBe(eerste);
    const archief = (await groups()).find((g) => g.archive)!;
    expect(archief).toMatchObject({ name: "Archief", archive: true });
    expect(r.groupId).toBe(archief.id);
    // Nog een keer: dezelfde groep, geen tweede archief.
    const tweede = await createRow(ann, bord, { title: "Flyer", props: { [gp]: eerste } });
    expect((await archiveRow(ann, tweede.id)).groupId).toBe(archief.id);
    expect((await groups()).filter((g) => g.archive)).toHaveLength(1);
    // Terug.
    expect((await unarchiveRow(ann, item.id, r.previousGroupId)).groupId).toBe(eerste);
    const rows = (await getDatabase(ann, bord, { lazyArchive: false } as never)).rows;
    expect(rows.find((x) => x.id === item.id)?.props[gp]).toBe(eerste);
  });

  it("alleen met bewerkrecht", async () => {
    const item = await createRow(ann, bord, { title: "Poster", props: { [gp]: eerste } });
    await expect(archiveRow(lezer, item.id)).rejects.toThrow();
  });

  it("een groep archiveren en weer gewoon maken", async () => {
    await setGroupArchived(ann, bord, eerste, true);
    expect((await groups()).find((g) => g.id === eerste)?.archive).toBe(true);
    await setGroupArchived(ann, bord, eerste, false);
    expect((await groups()).find((g) => g.id === eerste)?.archive).toBeUndefined();
  });

  it("via de API en als actie in een automatisering", async () => {
    const item = await createRow(ann, bord, { title: "Video", props: { [gp]: eerste } });
    const r = (await runTool(ann, "archive_item", { rowId: item.id })) as { previousGroupId: string };
    expect(r.previousGroupId).toBe(eerste);
    expect(await runTool(ann, "unarchive_item", { rowId: item.id })).toMatchObject({ groupId: eerste });
    expect(await runTool(ann, "archive_group", { databaseId: bord, groupId: eerste, archived: false })).toEqual({ groupId: eerste, archived: false });
    expect(describeAction({ type: "archive" }, (await getDatabase(ann, bord)).schema, {})).toBe("archiveer het item");
  });
});
