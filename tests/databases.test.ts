import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { AccessError, getSidebar, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import {
  completeTask,
  createDatabase,
  createRow,
  deleteRow,
  getDatabase,
  myTasks,
  quickAddTodo,
  rescheduleTask,
  saveSchema,
  updateRow,
} from "@/lib/databases";
import { dayKey, addDays } from "@/lib/db-model";

const stamp = Date.now();
let fay: CurrentUser, nikita: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });
const today = dayKey(new Date());

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: `db-fay-${stamp}`, email: `db-fay-${stamp}@test.local`, name: "Fay" }));
  nikita = cu(await upsertUserFromLogin({ entraOid: `db-nikita-${stamp}`, email: `db-nikita-${stamp}@test.local`, name: "Nikita" }));
});

const privateSpace = async (u: CurrentUser) => (await getSidebar(u)).privateSpace!;

describe("neutraal begin van een nieuw account (besluit 39 en 40)", () => {
  it("zet bij de eerste login alleen Notities klaar, met To-do en Algemeen", async () => {
    expect((await privateSpace(fay)).pages.map((p) => p.title)).toEqual(["Notities"]);
    const [me] = await db.select({ todo: users.todoPageId, notes: users.notesPageId, toegewezen: users.showAssigned }).from(users).where(eq(users.id, fay.id));
    expect(me.todo).toBeNull();
    expect(me.notes).toBeTruthy();
    // Items van borden staan in Mijn werk en niet ook nog in Alles.
    expect(me.toegewezen).toBe(false);
    const notes = await getDatabase(fay, me.notes!);
    const lists = notes.schema.properties.find((p) => p.name === "Categorie")!.options!;
    expect(lists.map((l) => [l.name, l.kind ?? "note"])).toEqual([["To-do", "task"], ["Algemeen", "note"]]);
    expect(notes.schema.views.some((v) => v.type === "ticktick")).toBe(true);
  });

  it("doet dat maar één keer", async () => {
    await upsertUserFromLogin({ entraOid: `db-fay-${stamp}`, email: `db-fay-${stamp}@test.local`, name: "Fay" });
    const titles = (await privateSpace(fay)).pages.map((p) => p.title);
    expect(titles.filter((t) => t === "Notities")).toHaveLength(1);
  });
});

describe("databases en rijen (R30–R34)", () => {
  it("maakt een database met rijen; rijen staan niet in de zijbalk", async () => {
    const space = await privateSpace(fay);
    const { id } = await createDatabase(fay, { spaceId: space.space.id }, { title: "Contentkalender", template: "contentkalender" });
    const row = await createRow(fay, id, { title: "Kerstvideo" });
    const data = await getDatabase(fay, id);
    expect(data.rows.map((r) => r.title)).toEqual(["Kerstvideo"]);
    expect(data.schema.views.map((v) => v.name)).toEqual(["Kalender", "Alles", "Per type", "Per status"]);
    const status = data.schema.properties.find((p) => p.type === "status")!;
    expect(row.props[status.id]).toBe(status.options![0].id); // standaard: Concept
    expect((await privateSpace(fay)).pages.map((p) => p.id)).not.toContain(row.id);
  });

  it("negeert ongeldige waarden en onbekende velden", async () => {
    const space = await privateSpace(fay);
    const { id } = await createDatabase(fay, { spaceId: space.space.id }, { template: "taken" });
    const data = await getDatabase(fay, id);
    const datum = data.schema.properties.find((p) => p.type === "date")!;
    const row = await createRow(fay, id, { title: "x", props: { [datum.id]: { start: "morgen" }, verzonnen: 1 } });
    expect(row.props[datum.id]).toBeNull();
    expect("verzonnen" in row.props).toBe(false);
  });

  it("laat alleen wie mag bewerken rijen en velden aanpassen", async () => {
    const space = await privateSpace(fay);
    const { id } = await createDatabase(fay, { spaceId: space.space.id }, { title: "Gedeeld", template: "taken" });
    const row = await createRow(fay, id, { title: "Taak" });
    await sharePage(fay, id, nikita.id, "read");
    const asNikita = await getDatabase(nikita, id);
    expect(asNikita.canEdit).toBe(false);
    await expect(updateRow(nikita, row.id, { title: "Hack" })).rejects.toBeInstanceOf(AccessError);
    await expect(saveSchema(nikita, id, asNikita.schema)).rejects.toBeInstanceOf(AccessError);
    await expect(createRow(nikita, id, { title: "Nee" })).rejects.toBeInstanceOf(AccessError);

    await sharePage(fay, id, nikita.id, "edit");
    await updateRow(nikita, row.id, { title: "Aangepast door Nikita" });
    expect((await getDatabase(fay, id)).rows[0].title).toBe("Aangepast door Nikita");
  });

  it("weigert een ongeldig schema", async () => {
    const space = await privateSpace(fay);
    const { id } = await createDatabase(fay, { spaceId: space.space.id });
    await expect(saveSchema(fay, id, { properties: [], views: [] })).rejects.toThrow();
  });

  it("zet een verwijderde rij in de prullenbak", async () => {
    const space = await privateSpace(fay);
    const { id } = await createDatabase(fay, { spaceId: space.space.id });
    const row = await createRow(fay, id, { title: "Weg" });
    await deleteRow(fay, row.id);
    expect((await getDatabase(fay, id)).rows).toHaveLength(0);
    const [r] = await db.select({ deletedAt: pages.deletedAt }).from(pages).where(eq(pages.id, row.id));
    expect(r.deletedAt).not.toBeNull();
  });
});

describe("Mijn taken en To Do (R35, R36)", () => {
  it("toont eigen To Do-taken en taken waar je bij staat, zonder afgeronde", async () => {
    const mine = await quickAddTodo(fay, `Pinterest pins ${stamp}`, today);
    const space = await privateSpace(nikita);
    const { id } = await createDatabase(nikita, { spaceId: space.space.id }, { title: "Teamtaken", template: "taken" });
    await sharePage(nikita, id, fay.id, "edit");
    const data = await getDatabase(nikita, id);
    const wie = data.schema.properties.find((p) => p.type === "person")!;
    const assigned = await createRow(nikita, id, { title: `Shoot voorbereiden ${stamp}`, props: { [wie.id]: [fay.id] } });
    await createRow(nikita, id, { title: `Niet voor Fay ${stamp}` });

    const titles = (await myTasks(fay)).map((t) => t.title);
    expect(titles).toContain(`Pinterest pins ${stamp}`);
    expect(titles).toContain(`Shoot voorbereiden ${stamp}`);
    expect(titles).not.toContain(`Niet voor Fay ${stamp}`);

    await completeTask(fay, assigned.id);
    expect((await myTasks(fay)).map((t) => t.id)).not.toContain(assigned.id);
    expect((await myTasks(fay)).find((t) => t.id === mine.id)?.day).toBe(today);
  });

  it("schuift een taak door naar morgen en houdt de tijd", async () => {
    const t = await quickAddTodo(fay, `Doorschuiven ${stamp}`, today);
    await rescheduleTask(fay, t.id, addDays(today, 1));
    expect((await myTasks(fay)).find((x) => x.id === t.id)?.day).toBe(addDays(today, 1));
  });

  it("laat een collega jouw To Do niet aanpassen", async () => {
    const t = await quickAddTodo(fay, `Privé taak ${stamp}`, today);
    await expect(completeTask(nikita, t.id)).rejects.toBeInstanceOf(AccessError);
    expect((await myTasks(nikita)).map((x) => x.id)).not.toContain(t.id);
  });
});

describe("samentelling over een formule, via de API (gebied 5, groep F)", () => {
  it("get_database geeft de som van een formuleveld in de gekoppelde database; een verwijderde taak telt niet", async () => {
    const { ensurePrivateSpace } = await import("@/lib/access");
    const { createDatabase, createRow, deleteRow, getDatabase, saveSchema } = await import("@/lib/databases");
    const { runTool } = await import("@/lib/api/tools");
    const u = await upsertUserFromLogin({ entraOid: null, email: `db-f-${Date.now()}@test.local`, name: "F" });
    const me: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const space = await ensurePrivateSpace(me);
    const taken = await createDatabase(me, { spaceId: space.id }, { title: "Taken", template: "leeg" });
    const t0 = (await getDatabase(me, taken.id)).schema;
    await saveSchema(me, taken.id, { ...t0, properties: [...t0.properties, { id: "uren", name: "Uren", type: "number" }, { id: "dubbel", name: "Dubbel", type: "formula", formula: { expression: 'prop("Uren") * 2' } }] }, t0);
    const a = await createRow(me, taken.id, { title: "A", props: { uren: 3 } });
    const b = await createRow(me, taken.id, { title: "B", props: { uren: 4 } });
    const proj = await createDatabase(me, { spaceId: space.id }, { title: "Projecten", template: "leeg" });
    const p0 = (await getDatabase(me, proj.id)).schema;
    await saveSchema(me, proj.id, {
      ...p0,
      properties: [
        ...p0.properties,
        { id: "rel", name: "Taken", type: "relation", relation: { databaseId: taken.id } },
        { id: "somdubbel", name: "Som dubbel", type: "rollup", rollup: { relation: "rel", target: "dubbel", fn: "sum" } },
      ],
    }, p0);
    const p = await createRow(me, proj.id, { title: "P", props: { rel: [a.id, b.id] } });
    const read = async () => ((await runTool(me, "get_database", { databaseId: proj.id })) as { rows: { id: string; props: Record<string, unknown>; values: Record<string, unknown> }[] }).rows.find((x) => x.id === p.id)!;
    expect((await read()).props.somdubbel).toBe(14);
    await deleteRow(me, b.id);
    const after = await read();
    expect(after.props.somdubbel).toBe(6);
    expect(JSON.stringify(after.values)).not.toContain("Naamloos");
  });
});

describe("vergrendelde database: nieuwe keuzes (gebied 5, groep I)", () => {
  it("wie alleen mag bewerken, kan geen keuze toevoegen (cel, rijpagina, API); wie volledige toegang heeft wel", async () => {
    const { ensurePrivateSpace } = await import("@/lib/access");
    const { addOption, createDatabase, createRow, getDatabase, getRowContext, saveSchema } = await import("@/lib/databases");
    const { runTool } = await import("@/lib/api/tools");
    const mk = async (n: string): Promise<CurrentUser> => {
      const u = await upsertUserFromLogin({ entraOid: null, email: `db-i-${n}-${Date.now()}@test.local`, name: n });
      return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    };
    const owner = await mk("eigenaar");
    const editor = await mk("bewerker");
    const d = await createDatabase(owner, { spaceId: (await ensurePrivateSpace(owner)).id }, { title: "Slot", template: "leeg" });
    const s0 = (await getDatabase(owner, d.id)).schema;
    await saveSchema(owner, d.id, { ...s0, properties: [...s0.properties, { id: "soort", name: "Soort", type: "select", options: [{ id: "a", name: "A", color: "blue" }] }] }, s0);
    const row = await createRow(owner, d.id, { title: "R" });
    await sharePage(owner, d.id, editor.id, "edit");
    // Niet vergrendeld: een bewerker mag een keuze toevoegen.
    await addOption(editor, d.id, "soort", { id: "b", name: "B", color: "red" });
    expect((await getRowContext(editor, row.id))!.canCreateOptions).toBe(true);

    const s1 = (await getDatabase(owner, d.id)).schema;
    await saveSchema(owner, d.id, { ...s1, locked: true }, s1);
    await expect(addOption(editor, d.id, "soort", { id: "c", name: "C", color: "green" })).rejects.toThrow(/vergrendeld/);
    await expect(runTool(editor, "add_database_option", { databaseId: d.id, property: "Soort", name: "D" })).rejects.toThrow(/vergrendeld/);
    expect((await getRowContext(editor, row.id))!.canCreateOptions).toBe(false);
    expect((await getDatabase(editor, d.id)).canEditSchema).toBe(false);
    // Wie volledige toegang heeft, mag het nog wel.
    await addOption(owner, d.id, "soort", { id: "e", name: "E", color: "purple" });
    expect((await getRowContext(owner, row.id))!.canCreateOptions).toBe(true);
    expect((await getDatabase(owner, d.id)).schema.properties.find((p) => p.id === "soort")!.options!.map((o) => o.name)).toEqual(["A", "B", "E"]);
  });
});
