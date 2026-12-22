import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { createPage, ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { firstOfType, noteListProperty, notesViewOf } from "@/lib/db-model";
import { listNotes, notesDatabaseFor } from "@/lib/notes";
import { migrateOldTaskLists, planMigration } from "@/lib/notes-migrate";
import { makeDbSchema } from "@/lib/db-templates";
import { personalDatabases } from "@/lib/personal";
import { setReminder } from "@/lib/reminders";

const stamp = Date.now();
let me: CurrentUser;

async function user(tag: string): Promise<CurrentUser> {
  const u = await upsertUserFromLogin({ entraOid: `oud-${tag}-${stamp}`, email: `oud-${tag}-${stamp}@test.local`, name: `Oud ${tag}` });
  return { ...u, isAdmin: false } as CurrentUser;
}

/** Een werkplek van vóór 1.28: Notities plus een eigen To Do en Kalender en taken. */
async function legacy(u: CurrentUser) {
  const space = await ensurePrivateSpace(u);
  const notes = await notesDatabaseFor(u, null);
  const todo = await createDatabase(u, { spaceId: space.id }, { title: "To Do", template: "todo" });
  const cal = await createDatabase(u, { spaceId: space.id }, { title: "Kalender en taken", template: "taken" });
  await db.update(users).set({ todoPageId: todo.id, calendarPageId: cal.id }).where(eq(users.id, u.id));
  return { notes, todo: todo.id, cal: cal.id };
}

beforeAll(async () => {
  me = await user("a");
});

describe("planMigration (puur)", () => {
  it("maakt een takenlijst, zet datum, klaar en kolommen goed en verliest geen veld", () => {
    const target = makeDbSchema("notities");
    const source = makeDbSchema("todo");
    const plan = planMigration(target, source, "To Do");
    const list = noteListProperty(plan.schema, notesViewOf(plan.schema))!;
    const option = list.options!.find((o) => o.id === plan.listOptionId)!;
    expect(option).toMatchObject({ name: "To Do", kind: "task" });

    const status = firstOfType(source, "status")!;
    const klaar = status.options!.find((o) => o.group === "done")!;
    const datum = source.properties.find((p) => p.name === "Datum")!;
    const lijst = source.properties.find((p) => p.name === "Lijst")!;
    const insta = lijst.options!.find((o) => o.name === "Instagram")!;
    const props = plan.mapRow({ [status.id]: klaar.id, [datum.id]: { start: "2026-12-10" }, [lijst.id]: insta.id } as never);

    const byName = (n: string) => plan.schema.properties.find((p) => p.name === n)!;
    expect(props[list.id]).toBe(plan.listOptionId);
    expect(props[byName("Deadline").id]).toEqual({ start: "2026-12-10" });
    expect(props[byName("Klaar").id]).toBe(true);
    // "Lijst" bestaat niet in Notities en komt er als eigen kolom bij, met dezelfde keuzes.
    expect(byName("Lijst").options!.map((o) => o.name)).toContain("Instagram");
    expect(props[byName("Lijst").id]).toBe(insta.id);
    // De status blijft bewaard, als gewoon keuzeveld (anders zou Notities een bord lijken).
    expect(byName("Status").type).toBe("select");
    expect(props[byName("Status").id]).toBe(klaar.id);
  });

  it("geeft een lijst een andere naam als die al bestaat", () => {
    const target = makeDbSchema("notities");
    const first = planMigration(target, makeDbSchema("todo"), "To-do");
    const list = noteListProperty(first.schema, notesViewOf(first.schema))!;
    expect(list.options!.find((o) => o.id === first.listOptionId)!.name).toBe("To-do (oud)");
  });
});

describe("migrateOldTaskLists", () => {
  it("verhuist To Do en Kalender en taken naar lijsten in Notities, met dezelfde pagina's", async () => {
    const l = await legacy(me);
    const todoSchema = (await getDatabase(me, l.todo)).schema;
    const datum = todoSchema.properties.find((p) => p.name === "Datum")!;
    const a = await createRow(me, l.todo, { title: "Bellen met de drukker", props: { [datum.id]: { start: "2026-12-11" } } });
    const b = await createRow(me, l.cal, { title: "Fotoshoot plannen" });
    await setReminder(me, a.id, "2026-12-11T09:00");

    const home = await createPage(me, { spaceId: (await ensurePrivateSpace(me)).id, title: "Mijn werkplek" });
    await db.update(pages).set({ content: { type: "doc", blocks: [{ type: "database", props: { databaseId: l.todo, viewId: "" } }] } }).where(eq(pages.id, home.id));
    expect(await migrateOldTaskLists(me)).toBe(2);
    expect(await migrateOldTaskLists(me)).toBe(0); // één keer

    const [rowA] = await db.select().from(pages).where(eq(pages.id, a.id));
    expect(rowA.parentId).toBe(l.notes);
    const [old] = await db.select().from(pages).where(eq(pages.id, l.todo));
    expect(old.deletedAt).not.toBeNull(); // in de prullenbak, terug te zetten
    const [homeAfter] = await db.select().from(pages).where(eq(pages.id, home.id));
    expect(JSON.stringify(homeAfter.content)).toContain(l.notes);
    expect(JSON.stringify(homeAfter.content)).not.toContain(l.todo);
    const p = await personalDatabases(me);
    expect(p.todo).toBeNull();

    const res = await listNotes(me, { list: "To Do" });
    const found = res.notes.find((i) => i.id === a.id)!;
    expect(found).toMatchObject({ title: "Bellen met de drukker", type: "task", deadline: "2026-12-11", list: "To Do" });
    expect(found.reminder).toBeTruthy(); // persoonlijke herinnering bleef aan dezelfde to-do hangen
    const cal = await listNotes(me, { list: "Kalender en taken" });
    expect(cal.notes.map((i) => i.id)).toContain(b.id);
  });

  it("doet niets bij een werkplek zonder oude takenbakken", async () => {
    const nieuw = await user("b");
    await notesDatabaseFor(nieuw, null);
    expect(await migrateOldTaskLists(nieuw)).toBe(0);
  });

  it("zoekt ontbrekende lijsten alleen privé en vervangt een gewiste, onthouden kalender niet", async () => {
    const u = await user("herken");
    const space = await ensurePrivateSpace(u);
    const lijst = (title: string) => createDatabase(u, { spaceId: space.id }, { title, template: "todo" });
    const alias = await notesDatabaseFor(u, null);
    await db.update(pages).set({ title: "Mijn notes" }).where(eq(pages.id, alias));
    const eigen = await lijst("NOTITIES");
    const kalender = await lijst("Kalender en taken");
    await db.update(users).set({ notesPageId: null, calendarPageId: null, todoPageId: alias }).where(eq(users.id, u.id));
    expect(await personalDatabases(u)).toMatchObject({ notes: eigen.id, calendar: kalender.id, todo: alias });
    await lijst("Kalender en taken");
    for (const id of [eigen.id, kalender.id]) await db.update(pages).set({ deletedAt: new Date() }).where(eq(pages.id, id));
    expect(await personalDatabases(u)).toMatchObject({ notes: alias, calendar: null, todo: alias });
    const ander = await user("ander");
    await db.update(pages).set({ deletedAt: new Date() }).where(eq(pages.id, await notesDatabaseFor(ander, null)));
    expect(await personalDatabases(ander)).toMatchObject({ notes: null, calendar: null, todo: null });
  });
});
