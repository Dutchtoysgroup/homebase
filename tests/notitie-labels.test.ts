import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addNote, listNotes, manageNoteLists, updateNote } from "@/lib/notes";
import { parseQuickLabels } from "@/lib/notes-model";

/** #35: to-do's en notities op onderwerp ordenen met labels, en daarop filteren. */
describe("labels in Notities & taken", () => {
  let noa: CurrentUser;
  beforeAll(async () => {
    const stamp = Date.now();
    const u = await upsertUserFromLogin({ entraOid: null, email: `labels-noa-${stamp}@test.local`, name: "Noa" });
    noa = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  });

  it("haalt #labels uit snel toevoegen", () => {
    expect(parseQuickLabels("Offerte nakijken #klant #urgent")).toEqual({ title: "Offerte nakijken", labels: ["klant", "urgent"] });
    expect(parseQuickLabels("#school huiswerk")).toEqual({ title: "huiswerk", labels: ["school"] });
    // Dubbel (ook met andere hoofdletters) maar één keer; zonder titel blijft de tekst staan.
    expect(parseQuickLabels("Bellen #Klant #klant")).toEqual({ title: "Bellen", labels: ["Klant"] });
    expect(parseQuickLabels("#klant")).toEqual({ title: "#klant", labels: [] });
    // Geen label: een # midden in een woord of een los #.
    expect(parseQuickLabels("Issue C#123 oplossen # nu")).toEqual({ title: "Issue C#123 oplossen # nu", labels: [] });
  });

  it("zet labels bij maken en bijwerken, en filtert erop", async () => {
    const a = await addNote(noa, { title: "Offerte nakijken", deadline: "2030-01-02", labels: ["Klant", "urgent"] });
    const b = await addNote(noa, { title: "Boodschappen", labels: ["klant"] });
    await addNote(noa, { title: "Zonder label" });

    const all = await listNotes(noa);
    expect(all.labels.map((l) => l.name)).toEqual(["Klant", "urgent"]);
    expect(all.labels.find((l) => l.name === "Klant")!.count).toBe(2);
    expect(all.notes.find((n) => n.id === a.id)!.labels).toEqual(["Klant", "urgent"]);

    const klant = await listNotes(noa, { list: "#klant" });
    expect(klant.notes.map((n) => n.title).sort()).toEqual(["Boodschappen", "Offerte nakijken"]);

    await updateNote(noa, { id: b.id, labels: ["thuis"] });
    expect((await listNotes(noa, { list: "#klant" })).notes.map((n) => n.title)).toEqual(["Offerte nakijken"]);
    expect((await listNotes(noa, { list: "#thuis" })).notes.map((n) => n.title)).toEqual(["Boodschappen"]);

    await updateNote(noa, { id: b.id, labels: [] });
    expect((await listNotes(noa, { list: "#thuis" })).notes).toEqual([]);

    // Afgevinkt: niet meer in het label (wel in Voltooid).
    await updateNote(noa, { id: a.id, done: true });
    expect((await listNotes(noa, { list: "#klant" })).notes).toEqual([]);

    await expect(listNotes(noa, { list: "#bestaatniet" })).rejects.toBeInstanceOf(AccessError);
  });

  it("beheert labels met manage_note_lists", async () => {
    await manageNoteLists(noa, { action: "create_label", name: "#Project X", color: "green" });
    await expect(manageNoteLists(noa, { action: "create_label", name: "project x" })).rejects.toBeInstanceOf(AccessError);
    const n = await addNote(noa, { title: "Kick-off plannen", labels: ["project x"] });
    await manageNoteLists(noa, { action: "update_label", name: "Project X", newName: "Project Y", color: "red" });
    let list = await listNotes(noa);
    expect(list.labels.find((l) => l.name === "Project Y")).toMatchObject({ color: "red", count: 1 });
    expect(list.notes.find((x) => x.id === n.id)!.labels).toEqual(["Project Y"]);

    await manageNoteLists(noa, { action: "delete_label", name: "project y" });
    list = await listNotes(noa);
    expect(list.labels.some((l) => l.name === "Project Y")).toBe(false);
    expect(list.notes.find((x) => x.id === n.id)!.labels).toBeUndefined();
  });
});
