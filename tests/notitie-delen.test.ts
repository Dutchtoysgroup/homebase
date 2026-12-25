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
  let ann: CurrentUser, fay: CurrentUser, noteId: string;
  const cu = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `deel-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };

  beforeAll(async () => {
    [ann, fay] = await Promise.all([cu("Ann"), cu("Fay")]);
    noteId = (await addNote(ann, { title: "Ideeën kerst", deadline: null, list: undefined })).id;
  });

  it("de eigenaar ziet met wie hij nog kan delen", async () => {
    const s = await pageSharing(ann, noteId);
    expect(s.grants).toEqual([]);
    expect(s.colleagues.map((c) => c.id)).toContain(fay.id);
    expect(s.colleagues.map((c) => c.id)).not.toContain(ann.id);
    await expect(pageSharing(fay, noteId)).rejects.toThrow();
  });

  it("gedeeld: de collega opent en bewerkt hem, zonder de privélijst te zien", async () => {
    await runTool(ann, "share_page", { pageId: noteId, person: fay.id, level: "edit" });
    expect((await getPageAccess(fay, noteId)).level).toBe("edit");
    // Dit faalde: de rijpagina eiste ook toegang tot de lijst erboven.
    const ctx = await getRowContext(fay, noteId);
    expect(ctx?.canCreateOptions).toBe(false);
    await updateRow(fay, noteId, { title: "Ideeën kerst (Fay)" });
    // De melding en de zijbalk openen hem in Notities & taken, niet in de lijst van Ann.
    const n = (await listNotifications(fay, 10)).find((x) => x.kind === "share" && x.pageId === noteId)!;
    expect(notificationHref(n)).toBe(`/notities?notitie=${noteId}`);
    expect((await getSidebar(fay)).sharedWithMe.find((p) => p.id === noteId)?.note).toBe(true);
    const s = (await runTool(ann, "get_page_sharing", { pageId: noteId })) as Awaited<ReturnType<typeof pageSharing>>;
    expect(s.grants).toEqual([{ userId: fay.id, name: "Fay", level: "edit" }]);
    expect(s.colleagues.map((c) => c.id)).not.toContain(fay.id);
  });

  it("slimme lijst Gedeeld: van Ann bij Fay, met Fay bij Ann", async () => {
    const forFay = await sharedNotes(fay);
    const item = forFay.items.find((i) => i.id === noteId)!;
    expect(item).toMatchObject({ source: "shared", tag: { name: "Van Ann" }, editable: true });
    expect(filterItems(forFay.items, "shared", "2026-12-07").map((i) => i.id)).toContain(noteId);
    expect((await sharedNotes(ann)).mine[noteId]).toEqual(["Fay"]);
    expect((await openNote(fay, noteId)).editable).toBe(true);
    // Via de API: de lijst Gedeeld, voor allebei.
    const viaFay = await listNotes(fay, { list: "Gedeeld" });
    expect(viaFay.notes.find((x) => x.id === noteId)).toMatchObject({ sharedBy: "Ann" });
    const viaAnn = await listNotes(ann, { list: "gedeeld" });
    expect(viaAnn.notes.find((x) => x.id === noteId)).toMatchObject({ sharedWith: ["Fay"] });
  });

  it("één betekenis van gedeeld met mij: zijbalk, Notities en zoeken zeggen hetzelfde (F7, NT-4, NT-5, NAV-8)", async () => {
    const { searchPages, describeHits } = await import("@/lib/search");
    const { isDoorMijGedeeld, isGedeeldMetMij } = await import("@/lib/notes-model");
    const sidebarNotes = (await getSidebar(fay)).sharedWithMe.filter((p) => p.note).map((p) => p.id);
    expect((await sharedNotes(fay)).items.map((i) => i.id).sort()).toEqual(sidebarNotes.sort());
    // Zoeken noemt hem zoals Notities ("Van Ann", een notitie) en opent hem op dezelfde plek als de zijbalk.
    const hit = (await searchPages(fay, "Ideeën kerst")).find((h) => h.id === noteId)!;
    expect(hit.spaceName).toBe("Van Ann");
    expect((await describeHits(fay, [hit]))[noteId]).toMatchObject({ type: "note", href: `/notities?notitie=${noteId}` });
    // Voor Ann zelf blijft het haar eigen notitie in Privé.
    expect((await searchPages(ann, "Ideeën kerst")).find((h) => h.id === noteId)?.spaceName).toBe("Privé");
    // In de lijst Gedeeld: met mij gedeeld en door mij gedeeld apart.
    const forFay = (await sharedNotes(fay)).items.find((i) => i.id === noteId)!;
    expect(isGedeeldMetMij(forFay)).toBe(true);
    expect(isDoorMijGedeeld({ source: "notes", sharedWith: ["Fay"] })).toBe(true);
    expect(isDoorMijGedeeld({ source: "notes", sharedWith: [] })).toBe(false);
  });

  it("Fay zet een deadline, vinkt af en weer open, zonder de lijst van Ann", async () => {
    await updateNote(ann, { id: noteId, deadline: "2026-12-20" }); // Ann maakt er een taak van
    await updateNote(fay, { id: noteId, deadline: "2026-12-22", title: "Ideeën kerst" });
    let item = (await sharedNotes(fay)).items.find((i) => i.id === noteId)!;
    expect(item).toMatchObject({ kind: "task", due: "2026-12-22", title: "Ideeën kerst" });
    const r = await completeNote(fay, noteId);
    expect(r.next).toBeNull();
    item = (await sharedNotes(fay)).items.find((i) => i.id === noteId)!;
    expect(item.done).toBe(true);
    await undoCompleteNote(fay, noteId, r.undo);
    item = (await sharedNotes(fay)).items.find((i) => i.id === noteId)!;
    expect(item.done).toBe(false);
    // Wat bij Ann hoort, kan Fay niet.
    await expect(updateNote(fay, { id: noteId, pinned: true })).rejects.toThrow(/eigenaar/);
  });

  it("alleen lezen: wel zien, niet aanpassen", async () => {
    await runTool(ann, "share_page", { pageId: noteId, person: fay.id, level: "read" });
    expect((await sharedNotes(fay)).items.find((i) => i.id === noteId)?.editable).toBe(false);
    await expect(updateNote(fay, { id: noteId, title: "Anders" })).rejects.toThrow();
  });

  it("gedeelde pagina's en borden staan bij wie ze deelde, met dezelfde rechten als de zijbalk (NT-4)", async () => {
    const { createPage } = await import("@/lib/access");
    const { createDatabase } = await import("@/lib/databases");
    const spaceId = (await getSidebar(ann)).privateSpace!.space.id;
    const pagina = await createPage(ann, { spaceId, title: "Draaiboek" });
    const bord = await createDatabase(ann, { spaceId }, { title: "Planning", template: "bord" });
    const geheim = await createPage(ann, { spaceId, title: "Alleen van Ann" });
    for (const p of [pagina, bord]) await runTool(ann, "share_page", { pageId: p.id, person: fay.id, level: "read" });
    const { paginas, items } = await sharedNotes(fay);
    expect(paginas.map((p) => [p.title, p.soort, p.owner.name]).sort()).toEqual([["Draaiboek", "pagina", "Ann"], ["Planning", "bord", "Ann"]]);
    expect(paginas.some((p) => p.id === geheim.id)).toBe(false);
    // Een notitie staat bij de notities, niet nog eens bij de pagina's.
    expect(items.map((i) => i.id)).toContain(noteId);
    expect(paginas.map((p) => p.id)).not.toContain(noteId);
    // Ook via de API, onder dezelfde collega.
    const viaApi = (await listNotes(fay)) as unknown as { sharedWithMe: { sharedBy: string; pages: { title: string; type: string }[] }[] };
    expect(viaApi.sharedWithMe.find((c) => c.sharedBy === "Ann")?.pages.map((p) => p.type).sort()).toEqual(["board", "page"]);
    // Ann ziet hier niets van zichzelf, en na stoppen is het bij Fay weg.
    expect((await sharedNotes(ann)).paginas).toEqual([]);
    await runTool(ann, "unshare_page", { pageId: pagina.id, person: fay.id });
    expect((await sharedNotes(fay)).paginas.map((p) => p.title)).toEqual(["Planning"]);
  });

  it("de melding na delen noemt de plek waar je collega het vindt (besluit 33)", async () => {
    const { createPage } = await import("@/lib/access");
    const { createSharedSpace, setSharedSpaceMember } = await import("@/lib/spaces");
    const { plekVoorCollega } = await import("@/lib/gedeeld");
    const { zetLab } = await import("@/lib/labs");
    const eigen = await createPage(ann, { spaceId: (await getSidebar(ann)).privateSpace!.space.id, title: "Voor Fay" });
    expect(await plekVoorCollega(ann, fay.id, noteId)).toBe("Gedeeld in Notities & taken");
    expect(await plekVoorCollega(ann, fay.id, eigen.id)).toBe("Gedeeld met mij");
    // In een team waar Fay in zit, vindt ze hem gewoon bij dat team.
    const baas = { ...ann, isAdmin: true };
    const team = await createSharedSpace(baas, "Campagneteam");
    const vanTeam = await createPage(ann, { spaceId: team.id, title: "Van het team" });
    expect(await plekVoorCollega(ann, fay.id, vanTeam.id)).toBe("Gedeeld met mij");
    await setSharedSpaceMember(ann, team.id, fay.id, "edit");
    expect(await plekVoorCollega(ann, fay.id, vanTeam.id)).toBe("Campagneteam");
    // Met de nieuwe Notities staat alles onder de naam van wie het deelde, ook een lijst.
    await zetLab(baas, "alleen-notities", { fase: "testers", testers: [fay.id] });
    for (const p of [noteId, eigen.id, undefined]) expect(await plekVoorCollega(ann, fay.id, p)).toBe("Gedeeld met mij › Ann");
    await zetLab(baas, "alleen-notities", { fase: "uit", testers: [] });
  });

  it("stoppen met delen", async () => {
    await runTool(ann, "unshare_page", { pageId: noteId, person: fay.id });
    await expect(getPageAccess(fay, noteId)).rejects.toThrow();
  });
});
