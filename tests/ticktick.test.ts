import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, createPage, ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { writeContent } from "@/lib/api/content";
import { createDatabase, createRow, getDatabase, notePreviews, PREVIEW_CHARS, saveSchema, updateRow } from "@/lib/databases";
import { dbSchemaSchema } from "@/lib/db-validation";
import { isNotesDatabase, newId, noteListProperty, notePinProperty, PIN_PROPERTY_NAME } from "@/lib/db-model";
import { openNote } from "@/lib/docs";
import { makeDbSchema } from "@/lib/db-templates";

const stamp = Date.now();
const cu = (u: CurrentUser): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });
let ricardo: CurrentUser, sam: CurrentUser;

beforeAll(async () => {
  ricardo = cu(await upsertUserFromLogin({ entraOid: null, email: `tt-ricardo-${stamp}@test.local`, name: "Ricardo" }));
  sam = cu(await upsertUserFromLogin({ entraOid: null, email: `tt-sam-${stamp}@test.local`, name: "Sam" }));
});

describe("TickTick-weergave: model", () => {
  it("wordt alleen aangeboden bij notitiedatabases", () => {
    expect(isNotesDatabase("Notities")).toBe(true);
    expect(isNotesDatabase("Notities Klantenservice")).toBe(true);
    expect(isNotesDatabase("amazon notes")).toBe(true);
    expect(isNotesDatabase("To Do")).toBe(false);
    expect(isNotesDatabase("Notebook-aankoop")).toBe(false);
    expect(isNotesDatabase(null)).toBe(false);
  });

  it("het Notities-sjabloon heeft een TickTick-weergave met Categorie als lijsten", () => {
    const schema = makeDbSchema("notities");
    const view = schema.views.find((v) => v.type === "ticktick");
    expect(view).toBeTruthy();
    expect(noteListProperty(schema, view!)?.name).toBe("Categorie");
    expect(dbSchemaSchema.safeParse(schema).success).toBe(true);
  });

  it("valt terug op het eerste keuzeveld en herkent het vinkje Vastgezet", () => {
    const schema = makeDbSchema("notities");
    const view = { ...schema.views[0], type: "ticktick" as const, groupBy: null };
    expect(noteListProperty(schema, view)?.name).toBe("Categorie");
    expect(notePinProperty(schema)).toBeNull();
    const withPin = { ...schema, properties: [...schema.properties, { id: newId("p"), name: "vastgezet", type: "checkbox" as const }] };
    expect(notePinProperty(withPin)?.name).toBe("vastgezet");
  });
});

describe("TickTick-weergave: gegevens", () => {
  it("geeft voorvertoningen mee, zet vast via een gewoon veld, en opent notities met de juiste rechten", async () => {
    const space = await ensurePrivateSpace(ricardo);
    const home = await createPage(ricardo, { spaceId: space.id, title: "Thuis" });
    const notes = await createDatabase(ricardo, { parentId: home.id }, { title: "Notities", template: "notities" });

    const lang = "Allure: premium springervaring op poten. ".repeat(20);
    const a = await createRow(ricardo, notes.id, { title: "Trampolines" });
    await writeContent(ricardo, a.id, { markdown: lang, mode: "replace" });
    const b = await createRow(ricardo, notes.id, { title: "Leeg" });

    // Voorvertoningen alleen met een TickTick-weergave, ingekort, en lege notities niet.
    const data = await getDatabase(ricardo, notes.id);
    expect(data.schema.views.some((v) => v.type === "ticktick")).toBe(true);
    expect(data.previews?.[a.id]?.startsWith("Allure: premium")).toBe(true);
    expect(data.previews![a.id].length).toBeLessThanOrEqual(PREVIEW_CHARS);
    expect(data.previews?.[b.id]).toBeUndefined();
    expect(Object.keys(await notePreviews(ricardo, notes.id))).toEqual([a.id]);

    // Zonder TickTick-weergave geen voorvertoningen (scheelt werk bij gewone databases).
    const plain = await createDatabase(ricardo, { parentId: home.id }, { title: "Taken", template: "taken" });
    expect((await getDatabase(ricardo, plain.id)).previews).toBeUndefined();

    // Vastzetten = het vinkje Vastgezet: ook via de API en MCP te lezen en te zetten.
    const pin = { id: newId("p"), name: PIN_PROPERTY_NAME, type: "checkbox" as const };
    await saveSchema(ricardo, notes.id, { ...data.schema, properties: [...data.schema.properties, pin] }, data.schema);
    await updateRow(ricardo, a.id, { props: { [pin.id]: true } });
    const after = await getDatabase(ricardo, notes.id);
    expect(after.rows.find((r) => r.id === a.id)?.props[pin.id]).toBe(true);

    // Notitie openen: document en bewerkrecht; anderen niet zonder toegang; alleen rijen.
    const opened = await openNote(ricardo, a.id);
    expect(opened.editable).toBe(true);
    expect(opened.state).toBeTruthy();
    await expect(openNote(sam, a.id)).rejects.toBeInstanceOf(AccessError);
    await expect(notePreviews(sam, notes.id)).rejects.toBeInstanceOf(AccessError);
    await expect(openNote(ricardo, home.id)).rejects.toBeInstanceOf(AccessError);

    await sharePage(ricardo, notes.id, sam.id, "read");
    const readOnly = await openNote(sam, a.id);
    expect(readOnly.editable).toBe(false);
  });
});

describe("scherm Notities", () => {
  it("onthoudt je Notities, vindt hem bij oudere accounts, en maakt er anders een", async () => {
    const { notesDatabaseFor } = await import("@/lib/notes");
    const { db } = await import("@/db");
    const { users } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");

    // Nieuw account: de werkplek richt Notities in en onthoudt hem.
    const nieuw = cu(await upsertUserFromLogin({ entraOid: null, email: `tt-nieuw-${stamp}@test.local`, name: "Nieuw" }));
    const [row] = await db.select({ notes: users.notesPageId }).from(users).where(eq(users.id, nieuw.id));
    expect(row.notes).toBeTruthy();
    expect(await notesDatabaseFor(nieuw)).toBe(row.notes);

    // Ouder account (zonder onthouden id): gevonden op naam en daarna onthouden.
    await db.update(users).set({ notesPageId: null }).where(eq(users.id, nieuw.id));
    expect(await notesDatabaseFor(nieuw)).toBe(row.notes);
    const [again] = await db.select({ notes: users.notesPageId }).from(users).where(eq(users.id, nieuw.id));
    expect(again.notes).toBe(row.notes);

    // Een andere database openen mag alleen met toegang, en alleen een database.
    await expect(notesDatabaseFor(sam, row.notes)).rejects.toBeInstanceOf(AccessError);
    const page = await createPage(nieuw, { spaceId: (await ensurePrivateSpace(nieuw)).id, title: "Gewone pagina" });
    await expect(notesDatabaseFor(nieuw, page.id)).rejects.toBeInstanceOf(AccessError);
  });

  it("list_notes: lijsten, vastgezet eerst, zoeken en filteren; maakt niets aan", async () => {
    const { listNotes } = await import("@/lib/notes");
    const { runTool } = await import("@/lib/api/tools");
    const liv = cu(await upsertUserFromLogin({ entraOid: null, email: `tt-liv-${stamp}@test.local`, name: "Liv" }));
    const { notes } = await import("@/lib/notes").then(async (m) => ({ notes: await m.notesDatabaseFor(liv) }));
    await runTool(liv, "manage_note_lists", { action: "create_list", name: "Instagram", type: "note" });
    const data = await getDatabase(liv, notes);
    const cat = data.schema.properties.find((p) => p.name === "Categorie")!;
    const insta = cat.options!.find((o) => o.name === "Instagram")!;
    const pin = { id: newId("p"), name: PIN_PROPERTY_NAME, type: "checkbox" as const };
    await saveSchema(liv, notes, { ...data.schema, properties: [...data.schema.properties, pin] }, data.schema);
    const a = await createRow(liv, notes, { title: "Reels-ideeën", props: { [cat.id]: insta.id } });
    await writeContent(liv, a.id, { markdown: "Hook in de eerste seconde", mode: "replace" });
    const b = await createRow(liv, notes, { title: "Boodschappen" });
    await updateRow(liv, b.id, { props: { [pin.id]: true } });

    const all = await listNotes(liv);
    expect(all.notes[0].title).toBe("Boodschappen");
    expect(all.notes[0].pinned).toBe(true);
    expect(all.lists.find((l) => l.name === "Instagram")?.count).toBe(1);
    expect((await listNotes(liv, { list: "instagram" })).notes.map((n) => n.title)).toEqual(["Reels-ideeën"]);
    expect((await listNotes(liv, { query: "hook" })).notes.map((n) => n.preview)).toEqual(["Hook in de eerste seconde"]);
    expect((await listNotes(liv, { list: "Zonder lijst" })).notes.map((n) => n.title)).toEqual(["Boodschappen"]);
    await expect(listNotes(liv, { list: "Bestaat niet" })).rejects.toBeInstanceOf(AccessError);
    // Via de MCP hetzelfde.
    const viaTool = (await runTool(liv, "list_notes", { list: "Instagram" })) as { notes: { id: string }[] };
    expect(viaTool.notes.map((n) => n.id)).toEqual([a.id]);
  });

  it("notitieblok: je eigen Notities met een TickTick-weergave (die er zo nodig bij komt)", async () => {
    const { notesBlockFor, notesDatabaseFor } = await import("@/lib/notes");
    const kim = cu(await upsertUserFromLogin({ entraOid: null, email: `tt-kim-${stamp}@test.local`, name: "Kim" }));
    const id = await notesDatabaseFor(kim);
    // Zonder TickTick-weergave (zoals bij oudere databases): de weergave komt erbij, en de tweede keer dezelfde.
    const before = await getDatabase(kim, id);
    await saveSchema(kim, id, { ...before.schema, views: before.schema.views.filter((v) => v.type !== "ticktick") }, before.schema);
    const block = await notesBlockFor(kim);
    expect(block.databaseId).toBe(id);
    const after = await getDatabase(kim, id);
    expect(after.schema.views.find((v) => v.id === block.viewId)?.type).toBe("ticktick");
    expect((await notesBlockFor(kim)).viewId).toBe(block.viewId);
  });
});
