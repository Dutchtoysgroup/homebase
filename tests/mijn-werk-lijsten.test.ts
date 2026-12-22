import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { myTasks, provisionWorkspace } from "@/lib/databases";
import { addNote, completeNote, listForUndatedTodo, updateNote } from "@/lib/notes";
import { setReminder } from "@/lib/reminders";
import { deleteTaskList, restoreTaskList, saveTaskList, taskLists } from "@/lib/takenlijsten";
import { runTool } from "@/lib/api/tools";
import { db } from "@/db";
import { pages } from "@/db/schema";

let ik: CurrentUser;
let ander: CurrentUser;
const vind = async (id: string, wie = ik) => (await myTasks(wie)).find((t) => t.id === id);

async function nieuw(naam: string) {
  const u = await upsertUserFromLogin({ entraOid: null, email: `${naam}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.nl`, name: naam });
  const user = { id: u.id, name: u.name, email: u.email, isAdmin: false, active: true };
  await ensurePrivateSpace(user);
  await provisionWorkspace(user);
  return user;
}

beforeAll(async () => {
  ik = await nieuw("lijsten");
  ander = await nieuw("lijsten-ander");
});

describe("Mijn werk: lijst, prioriteit, herhalen en herinnering", () => {
  it("geeft de velden alleen mee als ze zijn ingesteld", async () => {
    const eerste = (await taskLists(ik))[0]!;
    const kaal = await addNote(ik, { title: "Kaal", list: eerste.name });
    const rijk = await addNote(ik, { title: "Rijk", list: eerste.name, deadline: "2026-12-04", priority: "hoog", repeat: "FREQ=WEEKLY" });
    await setReminder(ik, rijk.id, "2026-12-04T09:00");
    const a = (await vind(kaal.id))!;
    expect(a.listId).toBe(eerste.id);
    for (const veld of ["priority", "repeat", "reminder"]) expect(a).not.toHaveProperty(veld);
    expect(await vind(rijk.id)).toMatchObject({ listId: eerste.id, priority: 3, repeat: expect.stringContaining("FREQ=WEEKLY"), reminder: "2026-12-04T09:00" });
    // Ook via de API en MCP.
    const viaApi = (await runTool(ik, "my_tasks", {})) as { id: string; priority?: number }[];
    expect(viaApi.find((t) => t.id === rijk.id)?.priority).toBe(3);
  });

  it("maakt, hernoemt en kleurt een lijst, en weigert een dubbele of lege naam", async () => {
    const { id, lists } = await saveTaskList(ik, { name: "  Inkoop " });
    expect(lists.at(-1)).toMatchObject({ id, name: "Inkoop" });
    expect(lists.at(-1)!.color).not.toBe("gray");
    expect((await saveTaskList(ik, { id, name: "Inkoop 2027", color: "red" })).lists.at(-1)).toEqual({ id, name: "Inkoop 2027", color: "red" });
    await expect(saveTaskList(ik, { name: "inkoop 2027" })).rejects.toThrow("al een lijst");
    await expect(saveTaskList(ik, { name: "  " })).rejects.toThrow("een naam");
    await expect(saveTaskList(ik, { id: "bestaat-niet", name: "X" })).rejects.toThrow("bestaat niet meer");
    // Een ander raakt mijn lijsten nooit: die werkt altijd in zijn eigen Notities.
    await expect(saveTaskList(ander, { id, name: "Gekaapt" })).rejects.toThrow("bestaat niet meer");
  });

  it("verplaatst een to-do op id van de lijst", async () => {
    const { id, lists } = await saveTaskList(ik, { name: "Beurs" });
    const n = await addNote(ik, { title: "Stand boeken", list: lists[0]!.name });
    await updateNote(ik, { id: n.id, list: id });
    expect(await vind(n.id)).toMatchObject({ listId: id, listName: "Beurs" });
  });

  it("verwijdert een lijst zonder dat to-do's uit Mijn werk vallen, en draait dat terug", async () => {
    const { id, lists } = await saveTaskList(ik, { name: "Tijdelijk" });
    const eerste = lists[0]!;
    const open = await addNote(ik, { title: "Zonder datum", list: "Tijdelijk" });
    const klaar = await addNote(ik, { title: "Al klaar", list: "Tijdelijk" });
    await completeNote(ik, klaar.id);
    const [voor] = await db.select({ u: pages.updatedAt }).from(pages).where(eq(pages.id, klaar.id));
    const weg = await deleteTaskList(ik, id);
    expect(weg.to.id).toBe(eerste.id);
    expect(weg.lists.some((l) => l.id === id)).toBe(false);
    expect(weg.undo.rows.sort()).toEqual([open.id, klaar.id].sort());
    expect((await vind(open.id))?.listId).toBe(eerste.id);
    // Verhuizen is geen bijwerken: anders lijkt oud werk vandaag afgerond.
    const [na] = await db.select({ u: pages.updatedAt }).from(pages).where(eq(pages.id, klaar.id));
    expect(na!.u).toEqual(voor!.u);
    await restoreTaskList(ik, weg.undo);
    expect((await taskLists(ik)).findIndex((l) => l.id === id)).toBe(lists.findIndex((l) => l.id === id));
    expect(await vind(open.id)).toMatchObject({ listId: id, listName: "Tijdelijk" });
  });

  it("zet bij terugdraaien alleen terug wat nog op zijn plek staat", async () => {
    const { id } = await saveTaskList(ik, { name: "Verhuisd" });
    const doel = await saveTaskList(ik, { name: "Doel" });
    const n = await addNote(ik, { title: "Intussen verplaatst", list: "Verhuisd" });
    const weg = await deleteTaskList(ik, id);
    await updateNote(ik, { id: n.id, list: doel.id });
    await restoreTaskList(ik, weg.undo);
    expect((await vind(n.id))?.listId).toBe(doel.id);
  });

  it("laat je laatste takenlijst staan", async () => {
    const [enige, ...rest] = await taskLists(ander);
    for (const l of rest) await deleteTaskList(ander, l.id);
    await expect(deleteTaskList(ander, enige!.id)).rejects.toThrow("laatste lijst");
  });

  it("houdt een to-do zonder lijst in Mijn werk als de datum weggaat", async () => {
    const n = await addNote(ik, { title: "Los met datum", deadline: "2026-12-09" });
    expect((await vind(n.id))?.listId).toBeUndefined();
    const lijst = await listForUndatedTodo(ik, n.id);
    expect(lijst).toBe((await taskLists(ik))[0]!.id);
    await updateNote(ik, { id: n.id, deadline: null, list: lijst });
    expect(await vind(n.id)).toMatchObject({ day: null, listId: lijst });
    // Staat hij al in een lijst, dan hoeft er niets te verhuizen.
    expect(await listForUndatedTodo(ik, n.id)).toBeNull();
  });

  it("verhuist met delete_list en moveTo ook via de API", async () => {
    const { id, lists } = await saveTaskList(ik, { name: "Via API" });
    const n = await addNote(ik, { title: "API-taak", list: "Via API" });
    await runTool(ik, "manage_note_lists", { action: "delete_list", name: "Via API", moveTo: lists[0]!.name });
    expect((await vind(n.id))?.listId).toBe(lists[0]!.id);
    expect((await taskLists(ik)).some((l) => l.id === id)).toBe(false);
  });
});
