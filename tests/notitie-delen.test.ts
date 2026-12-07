import { beforeAll, describe, expect, it } from "vitest";
import { getPageAccess, pageSharing, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addNote } from "@/lib/notes";
import { getRowContext, updateRow } from "@/lib/databases";
import { listNotifications } from "@/lib/notifications";
import { notificationHref } from "@/lib/notification-text";
import { runTool } from "@/lib/api/tools";
import { completeNote, listNotes, sharedNotes, undoCompleteNote, updateNote } from "@/lib/notes";
import { openNote } from "@/lib/docs";
import { getSidebar } from "@/lib/access";
import { filterItems } from "@/lib/notes-model";

/** Een notitie delen met een collega (een rij uit je privélijst, zonder de lijst zelf). */
describe("notitie delen", () => {
  const stamp = Date.now();
  let ann: CurrentUser, liv: CurrentUser, noteId: string;
  const cu = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `deel-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };

  beforeAll(async () => {
    [ann, liv] = await Promise.all([cu("Ann"), cu("Liv")]);
    noteId = (await addNote(ann, { title: "Ideeën kerst", deadline: null, list: undefined })).id;
  });

  it("de eigenaar ziet met wie hij nog kan delen", async () => {
    const s = await pageSharing(ann, noteId);
    expect(s.grants).toEqual([]);
    expect(s.colleagues.map((c) => c.id)).toContain(liv.id);
    expect(s.colleagues.map((c) => c.id)).not.toContain(ann.id);
    await expect(pageSharing(liv, noteId)).rejects.toThrow();
  });

  it("gedeeld: de collega opent en bewerkt hem, zonder de privélijst te zien", async () => {
    await runTool(ann, "share_page", { pageId: noteId, person: liv.id, level: "edit" });
    expect((await getPageAccess(liv, noteId)).level).toBe("edit");
    // Dit faalde: de rijpagina eiste ook toegang tot de lijst erboven.
    const ctx = await getRowContext(liv, noteId);
    expect(ctx?.canCreateOptions).toBe(false);
    await updateRow(liv, noteId, { title: "Ideeën kerst (Liv)" });
    // De melding en de zijbalk openen hem in Notities & taken, niet in de lijst van Ann.
    const n = (await listNotifications(liv, 10)).find((x) => x.kind === "share" && x.pageId === noteId)!;
    expect(notificationHref(n)).toBe(`/notities?notitie=${noteId}`);
    expect((await getSidebar(liv)).sharedWithMe.find((p) => p.id === noteId)?.note).toBe(true);
    const s = (await runTool(ann, "get_page_sharing", { pageId: noteId })) as Awaited<ReturnType<typeof pageSharing>>;
    expect(s.grants).toEqual([{ userId: liv.id, name: "Liv", level: "edit" }]);
    expect(s.colleagues.map((c) => c.id)).not.toContain(liv.id);
  });

  it("slimme lijst Gedeeld: van Ann bij Liv, met Liv bij Ann", async () => {
    const forLiv = await sharedNotes(liv);
    const item = forLiv.items.find((i) => i.id === noteId)!;
    expect(item).toMatchObject({ source: "shared", tag: { name: "Van Ann" }, editable: true });
    expect(filterItems(forLiv.items, "shared", "2026-12-07").map((i) => i.id)).toContain(noteId);
    expect((await sharedNotes(ann)).mine[noteId]).toEqual(["Liv"]);
    expect((await openNote(liv, noteId)).editable).toBe(true);
    // Via de API: de lijst Gedeeld, voor allebei.
    const viaLiv = await listNotes(liv, { list: "Gedeeld" });
    expect(viaLiv.notes.find((x) => x.id === noteId)).toMatchObject({ sharedBy: "Ann" });
    const viaAnn = await listNotes(ann, { list: "gedeeld" });
    expect(viaAnn.notes.find((x) => x.id === noteId)).toMatchObject({ sharedWith: ["Liv"] });
  });

  it("Liv zet een deadline, vinkt af en weer open, zonder de lijst van Ann", async () => {
    await updateNote(ann, { id: noteId, deadline: "2026-12-20" }); // Ann maakt er een taak van
    await updateNote(liv, { id: noteId, deadline: "2026-12-22", title: "Ideeën kerst" });
    let item = (await sharedNotes(liv)).items.find((i) => i.id === noteId)!;
    expect(item).toMatchObject({ kind: "task", due: "2026-12-22", title: "Ideeën kerst" });
    const r = await completeNote(liv, noteId);
    expect(r.next).toBeNull();
    item = (await sharedNotes(liv)).items.find((i) => i.id === noteId)!;
    expect(item.done).toBe(true);
    await undoCompleteNote(liv, noteId, r.undo);
    item = (await sharedNotes(liv)).items.find((i) => i.id === noteId)!;
    expect(item.done).toBe(false);
    // Wat bij Ann hoort, kan Liv niet.
    await expect(updateNote(liv, { id: noteId, pinned: true })).rejects.toThrow(/eigenaar/);
  });

  it("alleen lezen: wel zien, niet aanpassen", async () => {
    await runTool(ann, "share_page", { pageId: noteId, person: liv.id, level: "read" });
    expect((await sharedNotes(liv)).items.find((i) => i.id === noteId)?.editable).toBe(false);
    await expect(updateNote(liv, { id: noteId, title: "Anders" })).rejects.toThrow();
  });

  it("stoppen met delen", async () => {
    await runTool(ann, "unshare_page", { pageId: noteId, person: liv.id });
    await expect(getPageAccess(liv, noteId)).rejects.toThrow();
  });
});
