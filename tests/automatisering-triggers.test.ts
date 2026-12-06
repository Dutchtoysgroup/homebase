import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { automationRuns } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, saveSchema, updateRow } from "@/lib/databases";
import { saveAutomation } from "@/lib/automations";
import { addComment, listComments } from "@/lib/comments";
import { submitForm } from "@/lib/forms";
import { describeAutomation, eventMatches } from "@/lib/automation-model";
import { newId, type DbSchema } from "@/lib/db-model";

/** Plan 4.7: de nieuwe triggers (update, formulier, alle subitems klaar, alles waar het item op wacht klaar). */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `at-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser;

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
});

async function newBoard(title: string, extra: { form?: boolean; deps?: boolean; subitems?: boolean } = {}) {
  const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title, template: "bord" })).id;
  await sharePage(ann, id, bob.id, "edit");
  if (extra.subitems) await addSubitem(ann, (await createRow(ann, id, { title: "Opzet" })).id, { title: "Eerste subitem" });
  let schema = (await getDatabase(ann, id)).schema as DbSchema;
  const props = [...schema.properties];
  const views = [...schema.views];
  if (extra.deps) props.push({ id: newId("p"), name: "Wacht op", type: "relation", relation: { databaseId: id }, dependsOn: true } as DbSchema["properties"][number]);
  if (extra.form) views.push({ id: "vform", name: "Formulier", type: "form", filters: [], sorts: [], form: { title: "Aanvraag", description: "", audience: "members", questions: [{ property: "title", required: true }] } } as DbSchema["views"][number]);
  if (extra.deps || extra.form) {
    await saveSchema(ann, id, { ...schema, properties: props, views });
    schema = (await getDatabase(ann, id)).schema as DbSchema;
  }
  const item = schema.properties.filter((p) => p.level !== "subitem");
  const status = item.find((p) => p.type === "status" && p.id !== schema.board!.groupProperty)!;
  const subStatus = schema.properties.find((p) => p.level === "subitem" && p.type === "status");
  return {
    id,
    schema,
    status: status.id,
    klaar: status.options!.find((o) => o.group === "done")!.id,
    bezig: status.options!.find((o) => o.group !== "done" && o.name !== "Nog niet gestart")?.id ?? status.options![0].id,
    subStatus: subStatus?.id,
    subKlaar: subStatus?.options!.find((o) => o.group === "done")!.id,
    wachtOp: schema.properties.find((p) => p.name === "Wacht op")?.id,
  };
}

const runsOf = (id: string) => db.select().from(automationRuns).where(eq(automationRuns.automationId, id));
const updatesOf = async (rowId: string) => (await listComments(ann, rowId)).threads.map((t) => t.body);

describe("model", () => {
  it("koppelt de nieuwe gebeurtenissen aan hun trigger en beschrijft ze", async () => {
    const schema = {} as DbSchema;
    const after = { title: "x", props: {} };
    expect(eventMatches({ type: "updateAdded" }, schema, { kind: "comment", before: after, after })).toBe(true);
    expect(eventMatches({ type: "updateAdded" }, schema, { kind: "updated", before: after, after })).toBe(false);
    expect(eventMatches({ type: "formSubmitted" }, schema, { kind: "created", before: null, after, viaForm: true })).toBe(true);
    expect(eventMatches({ type: "formSubmitted" }, schema, { kind: "created", before: null, after })).toBe(false);
    expect(eventMatches({ type: "itemCreated" }, schema, { kind: "created", before: null, after, viaForm: true })).toBe(true);
    expect(eventMatches({ type: "subitemsDone" }, schema, { kind: "subitemsDone", before: null, after })).toBe(true);
    expect(eventMatches({ type: "dependencyDone" }, schema, { kind: "subitemsDone", before: null, after })).toBe(false);
    const b = await newBoard("Zinnen");
    expect(describeAutomation({ trigger: { type: "subitemsDone" }, conditions: [], actions: [{ type: "complete" }] }, b.schema)).toBe("Als alle subitems van een item klaar zijn, dan zet het item op klaar.");
  });
});

describe("nieuwe triggers op een bord", () => {
  it("een update van iemand start de automatisering; een antwoord of een update van een automatisering niet", async () => {
    const b = await newBoard("Updates");
    const { id } = await saveAutomation(ann, b.id, { trigger: { type: "updateAdded" }, actions: [{ type: "setValue", column: b.status, value: b.bezig }, { type: "addUpdate", text: "Gezien door de automatisering." }] });
    const row = await createRow(ann, b.id, { title: "Poster" });
    const c = await addComment(bob, row.id, { body: "Kun je hier naar kijken?" });
    expect((await getDatabase(ann, b.id)).rows.find((r) => r.id === row.id)!.props[b.status]).toBe(b.bezig);
    // De update van de automatisering zelf start hem niet nog een keer.
    expect((await runsOf(id)).length).toBe(1);
    expect((await updatesOf(row.id)).filter((x) => x === "Gezien door de automatisering.")).toHaveLength(1);
    await addComment(ann, row.id, { body: "Ja", parentId: c.id });
    expect((await runsOf(id)).length).toBe(1);
  });

  it("een formulier: alleen inzendingen, niet een item dat iemand gewoon toevoegt", async () => {
    const b = await newBoard("Aanvragen", { form: true });
    const { id } = await saveAutomation(ann, b.id, { trigger: { type: "formSubmitted" }, actions: [{ type: "addUpdate", text: "Binnengekomen via het formulier." }] });
    await createRow(ann, b.id, { title: "Gewoon" });
    expect((await runsOf(id)).length).toBe(0);
    const sent = await submitForm(bob, b.id, "vform", { title: "Nieuwe banner" });
    expect(await updatesOf(sent.id)).toContain("Binnengekomen via het formulier.");
  });

  it("alle subitems klaar: pas bij het laatste, en dan op het hoofditem", async () => {
    const b = await newBoard("Subitems", { subitems: true });
    const { id } = await saveAutomation(ann, b.id, { trigger: { type: "subitemsDone" }, actions: [{ type: "complete" }] });
    const parent = await createRow(ann, b.id, { title: "Lancering" });
    const one = await addSubitem(ann, parent.id, { title: "Tekst" });
    const two = await addSubitem(ann, parent.id, { title: "Beeld" });
    await updateRow(ann, one.id, { props: { [b.subStatus!]: b.subKlaar } });
    expect((await runsOf(id)).length).toBe(0);
    await updateRow(bob, two.id, { props: { [b.subStatus!]: b.subKlaar } });
    const runs = await runsOf(id);
    expect(runs.length).toBe(1);
    expect(runs[0].rowId).toBe(parent.id);
    expect((await getDatabase(ann, b.id)).rows.find((r) => r.id === parent.id)!.props[b.status]).toBe(b.klaar);
    // Nog eens opslaan terwijl hij al klaar is: geen nieuwe keer.
    await updateRow(ann, two.id, { title: "Beeld (definitief)" });
    expect((await runsOf(id)).length).toBe(1);
  });

  it("alles waar een item op wacht klaar: pas als het laatste klaar is", async () => {
    const b = await newBoard("Planning", { deps: true });
    const { id } = await saveAutomation(ann, b.id, { trigger: { type: "dependencyDone" }, actions: [{ type: "addUpdate", text: "Je kunt beginnen." }] });
    const a = await createRow(ann, b.id, { title: "Script" });
    const c = await createRow(ann, b.id, { title: "Locatie" });
    const shoot = await createRow(ann, b.id, { title: "Opnames", props: { [b.wachtOp!]: [a.id, c.id] } });
    await updateRow(ann, a.id, { props: { [b.status]: b.klaar } });
    expect((await runsOf(id)).length).toBe(0);
    await updateRow(ann, c.id, { props: { [b.status]: b.klaar } });
    expect(await updatesOf(shoot.id)).toContain("Je kunt beginnen.");
  });

  it("weigert triggers die op dit bord of niveau niet kunnen", async () => {
    const plain = await newBoard("Zonder extra's");
    await expect(saveAutomation(ann, plain.id, { trigger: { type: "dependencyDone" }, actions: [{ type: "complete" }] })).rejects.toThrow(/Wacht op/);
    await expect(saveAutomation(ann, plain.id, { trigger: { type: "subitemsDone" }, actions: [{ type: "complete" }] })).rejects.toThrow(/geen subitems/);
    const sub = await newBoard("Met subitems", { subitems: true });
    await expect(saveAutomation(ann, sub.id, { level: "subitem", trigger: { type: "subitemsDone" }, actions: [{ type: "complete" }] })).rejects.toThrow(/gaat over items/);
  });
});
