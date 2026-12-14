import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, itemPanel, myTasks } from "@/lib/databases";
import { addNote, addTodoForItem, listNotes, manageNoteLists, updateNote } from "@/lib/notes";
import { subtasksByParent, topLevel, type NoteItem } from "@/lib/notes-model";

const item = (id: string, parentId: string | null = null, createdAt = "2030-01-01T00:00:00Z"): NoteItem =>
  ({ id, title: id, parentId, createdAt, kind: "task", done: false, source: "notes" }) as unknown as NoteItem;

/** #36: subtaken onder één taak. */
describe("subtaken in Notities & taken", () => {
  it("houdt subtaken onder hun hoofdtaak", () => {
    const items = [item("a"), item("b", "a", "2030-01-02T00:00:00Z"), item("c", "a", "2030-01-01T12:00:00Z"), item("wees", "weg")];
    // Een subtaak zonder (zichtbare) hoofdtaak staat gewoon in de lijst.
    expect(topLevel(items).map((i) => i.id)).toEqual(["a", "wees"]);
    expect(subtasksByParent(items).get("a")!.map((i) => i.id)).toEqual(["c", "b"]);
    expect(subtasksByParent(items).has("weg")).toBe(false);
  });

  let noa: CurrentUser;
  beforeAll(async () => {
    const stamp = Date.now();
    const u = await upsertUserFromLogin({ entraOid: null, email: `subtaken-noa-${stamp}@test.local`, name: "Noa" });
    noa = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  });

  it("maakt subtaken, toont ze bij de hoofdtaak en niet los in de lijst", async () => {
    await manageNoteLists(noa, { action: "create_list", name: "Verhuizen", type: "task" });
    const hoofd = await addNote(noa, { title: "Verhuizing regelen", list: "Verhuizen" });
    const een = await addNote(noa, { title: "Dozen halen", parentId: hoofd.id, deadline: "2030-03-01" });
    const twee = await addNote(noa, { title: "Busje huren", parentId: hoofd.id, labels: ["klusjes"] });

    // Een subtaak van een subtaak kan niet.
    await expect(addNote(noa, { title: "Te diep", parentId: een.id })).rejects.toBeInstanceOf(AccessError);

    const lijst = await listNotes(noa, { list: "Verhuizen" });
    expect(lijst.notes.map((n) => n.title)).toEqual(["Verhuizing regelen"]);
    const h = lijst.notes[0];
    expect(h.subtasks?.map((s) => s.title)).toEqual(["Dozen halen", "Busje huren"]);
    expect(h.subtasks?.[0]).toMatchObject({ done: false, deadline: "2030-03-01" });
    expect(lijst.lists.find((l) => l.name === "Verhuizen")!.count).toBe(1);

    // De subtaak zit in dezelfde lijst en weet zijn hoofdtaak.
    const alles = await listNotes(noa);
    const sub = alles.notes.find((n) => n.id === twee.id);
    expect(sub).toBeUndefined();
    const vandaag = await listNotes(noa, { list: "week" });
    expect(vandaag.notes.some((n) => n.id === een.id)).toBe(false); // deadline ligt verder weg

    await updateNote(noa, { id: een.id, done: true });
    const na = await listNotes(noa, { list: "Verhuizen" });
    expect(na.notes[0].subtasks?.find((s) => s.id === een.id)?.done).toBe(true);
  });

  it("geeft het itempaneel dezelfde subtaken als Notities & taken (#51)", async () => {
    const hoofd = await addNote(noa, { title: "Feest plannen", list: "Verhuizen" });
    // Nog zonder subtaken: wel een blok, zodat je er een kunt toevoegen.
    expect((await itemPanel(noa, hoofd.id)).subtasks).toEqual({ items: [], canEdit: true });
    const een = await addNote(noa, { title: "Taart bestellen", parentId: hoofd.id, deadline: "2030-04-01" });
    const twee = await addNote(noa, { title: "Gasten uitnodigen", parentId: hoofd.id });
    await updateNote(noa, { id: twee.id, done: true });
    const blok = (await itemPanel(noa, hoofd.id)).subtasks!;
    expect(blok.items.map((i) => [i.title, i.done, i.due])).toEqual([["Taart bestellen", false, "2030-04-01"], ["Gasten uitnodigen", true, null]]);
    // Mijn werk telt alleen wat nog open staat.
    expect((await myTasks(noa)).filter((t) => t.parentId === hoofd.id).map((t) => t.id)).toEqual([een.id]);
    // Een subtaak heeft zelf geen subtaken en wijst naar zijn hoofdtaak.
    const sub = await itemPanel(noa, een.id);
    expect(sub.subtasks).toBeNull();
    expect(sub.parent).toMatchObject({ id: hoofd.id });
  });

  it("toont de subtaken ook bij een to-do die bij een item hoort, en niet bij het item zelf", async () => {
    const bord = (await createDatabase(noa, { spaceId: (await ensurePrivateSpace(noa)).id }, { title: "Bord", template: "bord" })).id;
    const item = await createRow(noa, bord, { title: "Campagne" });
    const todo = await addTodoForItem(noa, item.id, "Briefing", null);
    await addNote(noa, { title: "Foto's kiezen", parentId: todo.id });
    expect((await itemPanel(noa, todo.id)).subtasks?.items.map((i) => i.title)).toEqual(["Foto's kiezen"]);
    expect((await itemPanel(noa, item.id)).subtasks).toBeNull();
  });

  it("weigert subtaken buiten je Notities", async () => {
    await expect(addNote(noa, { title: "Ergens anders", parentId: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow();
  });
});
