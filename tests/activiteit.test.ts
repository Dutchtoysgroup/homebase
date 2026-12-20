import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { itemActivity } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, deleteRow, getDatabase, restoreRow, updateRow } from "@/lib/databases";
import { setBoardRule } from "@/lib/boards";
import { saveAutomation } from "@/lib/automations";
import { listActivity, recordChanges, revertActivity } from "@/lib/activity";
import { activitySentence, changesOf, sameValue } from "@/lib/activity-model";
import { runTool } from "@/lib/api/tools";
import type { DbSchema } from "@/lib/db-model";

/** 4.6: het activiteitenlog. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `act-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, board: string, schema: DbSchema;
let c: { groep: string; eigenaar: string; status: string; datum: string };
let s: { start: string; bezig: string; klaar: string };

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
  schema = (await getDatabase(ann, board)).schema;
  const [groep, eigenaar, status, datum] = schema.properties;
  c = { groep: groep!.id, eigenaar: eigenaar!.id, status: status!.id, datum: datum!.id };
  const opt = (name: string) => status!.options!.find((o) => o.name === name)!.id;
  s = { start: opt("Nog niet gestart"), bezig: opt("In de maak"), klaar: opt("Volledig afgerond") };
  await sharePage(ann, board, bob.id, "edit");
});

describe("activiteitenlog (puur)", () => {
  it("alleen echte wijzigingen, leeg is leeg", () => {
    expect(sameValue(null, "")).toBe(true);
    expect(sameValue([], undefined)).toBe(true);
    expect(sameValue(["a"], ["a"])).toBe(true);
    const ch = changesOf(schema, { title: "A", props: { [c.status]: s.start, [c.eigenaar]: [] } }, { title: "A", props: { [c.status]: s.bezig, [c.eigenaar]: null } });
    expect(ch).toEqual([{ property: c.status, before: s.start, after: s.bezig }]);
    expect(changesOf(schema, { title: "A", props: {} }, { title: "B" })).toEqual([{ property: "title", before: "A", after: "B" }]);
  });

  it("zinnen", () => {
    expect(activitySentence({ kind: "updated", actorName: "Ann", field: "Status", from: "Bezig", to: "Klaar" })).toBe('Ann wijzigde Status van "Bezig" naar "Klaar"');
    expect(activitySentence({ kind: "updated", actorName: "Ann", field: "Deadline", from: "", to: "4 december 2026" })).toBe('Ann vulde Deadline in: "4 december 2026"');
    expect(activitySentence({ kind: "updated", actorName: "Ann", field: "Deadline", from: "4 december 2026", to: "", via: "Opruimen" })).toBe('Ann maakte Deadline leeg (was "4 december 2026") (automatisering Opruimen)');
    expect(activitySentence({ kind: "created", actorName: "Bob", field: "", from: "", to: "" })).toBe("Bob maakte dit item");
  });
});

describe("activiteitenlog (server)", () => {
  it("vereist ook voor het log van een los gedeeld item toegang tot het bord", async () => {
    const reader = await cu("Los");
    const row = await createRow(ann, board, { title: "Eén item" });
    await sharePage(ann, row.id, reader.id, "read");
    await expect(listActivity(reader, { rowId: row.id })).rejects.toThrow();
    await sharePage(ann, board, reader.id, "read");
    expect(await listActivity(reader, { rowId: row.id })).toMatchObject([{ kind: "created", canRevert: false }]);
  });

  it("voegt per veld samen, draait terug en bewaart de volgorde, actor en herkomst", async () => {
    const row = await createRow(ann, board, { title: "Test" });
    const save = (user: CurrentUser, via: string | null, fields: [string, string | null, string | null][]) =>
      recordChanges(user, board, row.id, fields.map(([property, before, after]) => ({ property, before, after })), via);
    await save(ann, null, [["a", null, "een"], ["b", "oud", "twee"], ["c", "oud", "drie"]]);
    await save(bob, null, [["c", "drie", "ander"]]);
    await save(ann, null, [["a", "een", ""], ["b", "twee", "nieuw"], ["c", "ander", "nieuw"], ["d", null, "toegevoegd"]]);
    await save(ann, "regel", [["d", "toegevoegd", "via"], ["d", "via", "laatste"]]);
    const log = await listActivity(ann, { rowId: row.id });
    expect(log.filter(e => e.kind === "updated").map(e => [e.actorName, e.from, e.to, e.via])).toEqual([
      ["Ann", "toegevoegd", "laatste", "regel"],
      ["Ann", "", "toegevoegd", null],
      ["Ann", "ander", "nieuw", null],
      ["Ann", "oud", "nieuw", null],
      ["Bob", "drie", "ander", null],
      ["Ann", "oud", "drie", null],
    ]);
  });

  it("bladert zonder gaten door wijzigingen binnen dezelfde milliseconde", async () => {
    const row = await createRow(ann, board, { title: "Snelle wijzigingen" });
    await db.insert(itemActivity).values([1, 2, 3].map(n => ({
      databaseId: board, actorId: ann.id, rowId: row.id, kind: "updated", property: "title",
      before: "Oud", after: "Titel " + n,
      at: sql`timestamptz '2026-01-01 12:00:00.001+00' + ${n} * interval '1 microsecond'`,
    })));
    let before = "2026-01-01T12:00:00.002Z";
    for (const n of [3, 2, 1]) {
      const log = await runTool(ann, "get_activity", { rowId: row.id, limit: 1, before }) as { at: string; to: string }[];
      expect(log).toMatchObject([{ to: "Titel " + n }]);
      before = log[0]!.at;
    }
  });

  it("legt aanmaken en wijzigen vast; snel na elkaar hetzelfde veld wordt één regel", async () => {
    const row = await createRow(ann, board, { title: "Zomeractie" });
    await updateRow(ann, row.id, { props: { [c.status]: s.bezig } });
    await updateRow(ann, row.id, { props: { [c.status]: s.klaar } });
    await updateRow(bob, row.id, { title: "Zomeractie 2027", props: { [c.eigenaar]: [bob.id] } });
    const log = await listActivity(ann, { rowId: row.id });
    expect(log.map((e) => e.sentence)).toEqual([
      expect.stringMatching(/^Bob (wijzigde Naam|vulde Eigenaar)/),
      expect.stringMatching(/^Bob (wijzigde Naam|vulde Eigenaar)/),
      'Ann wijzigde Status van "Nog niet gestart" naar "Volledig afgerond"',
      "Ann maakte dit item",
    ]);
    expect(log.find((e) => e.field === "Eigenaar")!.to).toBe("Bob");
  });

  it("terug naar de oude waarde binnen twee minuten: de regel verdwijnt", async () => {
    const row = await createRow(ann, board, { title: "Banner" });
    await updateRow(ann, row.id, { props: { [c.status]: s.bezig } });
    await updateRow(ann, row.id, { props: { [c.status]: s.start } });
    expect((await listActivity(ann, { rowId: row.id })).map((e) => e.kind)).toEqual(["created"]);
  });

  it("terugzetten", async () => {
    const row = await createRow(ann, board, { title: "Flyer" });
    await updateRow(bob, row.id, { props: { [c.status]: s.klaar } });
    const [change] = await listActivity(ann, { rowId: row.id });
    expect(change!.canRevert).toBe(true);
    await revertActivity(ann, change!.id);
    expect((await getDatabase(ann, board)).rows.find((r) => r.id === row.id)!.props[c.status]).toBe(s.start);
    const [latest] = await listActivity(ann, { rowId: row.id });
    expect(latest!.sentence).toBe('Ann wijzigde Status van "Volledig afgerond" naar "Nog niet gestart" (teruggezet)');
    await expect(revertActivity(ann, (await listActivity(ann, { rowId: row.id })).at(-1)!.id)).rejects.toThrow(/gewijzigde kolom/);
  });

  it("verwijderen, terugzetten en automatiseringen", async () => {
    await saveAutomation(ann, board, { name: "Klaar opruimen", trigger: { type: "columnChanged", column: c.status, to: s.klaar }, actions: [{ type: "setValue", column: c.datum, value: { start: "2026-12-04" } }] });
    const row = await createRow(ann, board, { title: "Nieuwsbrief" });
    await updateRow(ann, row.id, { props: { [c.status]: s.klaar } });
    await deleteRow(ann, row.id);
    await restoreRow(ann, row.id);
    const log = await listActivity(ann, { rowId: row.id });
    expect(log[0]!.kind).toBe("restored");
    expect(log[1]!.kind).toBe("deleted");
    expect(log.some((e) => e.via === "Klaar opruimen" && e.field === "Deadline")).toBe(true);
  });

  it("een afgeschermde kolom blijft verborgen, ook in het log en via de API", async () => {
    const row = await createRow(ann, board, { title: "Geheim" });
    await updateRow(ann, row.id, { props: { [c.datum]: { start: "2026-12-24" } } });
    await setBoardRule(ann, board, { targetType: "column", targetId: c.datum, viewers: [ann.id], editors: null });
    expect((await listActivity(ann, { rowId: row.id })).some((e) => e.field === "Deadline")).toBe(true);
    expect((await listActivity(bob, { rowId: row.id })).some((e) => e.field === "Deadline")).toBe(false);
    const viaApi = (await runTool(bob, "get_activity", { databaseId: board })) as { field: string; rowTitle: string }[];
    expect(viaApi.length).toBeGreaterThan(3);
    expect(viaApi.some((e) => e.field === "Deadline")).toBe(false);
    const stranger = await cu("Cas");
    await expect(listActivity(stranger, { databaseId: board })).rejects.toThrow();
    expect(await db.select().from(itemActivity).where(eq(itemActivity.databaseId, board))).not.toHaveLength(0);
  });

  it("verbergt ook de oude wijzigingen zodra de groep van een item afgeschermd is", async () => {
    const row = await createRow(ann, board, { title: "Andere groep" });
    const group = schema.properties.find(p => p.id === c.groep)!.options![1]!.id;
    await updateRow(ann, row.id, { props: { [c.groep]: group } });
    const visible = async () => (await listActivity(bob, { databaseId: board })).filter(a => a.rowId === row.id);
    expect(await visible()).toHaveLength(2);
    await setBoardRule(ann, board, { targetType: "group", targetId: group, viewers: [ann.id], editors: null });
    expect(await visible()).toEqual([]);
    await expect(listActivity(bob, { rowId: row.id })).rejects.toThrow();
    expect(await listActivity(ann, { rowId: row.id })).toHaveLength(2);
  });
});
