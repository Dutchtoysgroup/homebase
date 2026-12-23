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

  it("één betekenis van gedeeld met mij: zijbalk, Notities en zoeken zeggen hetzelfde (F7, NT-4, NT-5, NAV-8)", async () => {
    const { searchPages, describeHits } = await import("@/lib/search");
    const { isDoorMijGedeeld, isGedeeldMetMij } = await import("@/lib/notes-model");
    const sidebarNotes = (await getSidebar(liv)).sharedWithMe.filter((p) => p.note).map((p) => p.id);
    expect((await sharedNotes(liv)).items.map((i) => i.id).sort()).toEqual(sidebarNotes.sort());
    // Zoeken noemt hem zoals Notities ("Van Ann", een notitie) en opent hem op dezelfde plek als de zijbalk.
    const hit = (await searchPages(liv, "Ideeën kerst")).find((h) => h.id === noteId)!;
    expect(hit.spaceName).toBe("Van Ann");
    expect((await describeHits(liv, [hit]))[noteId]).toMatchObject({ type: "note", href: `/notities?notitie=${noteId}` });
    // Voor Ann zelf blijft het haar eigen notitie in Privé.
    expect((await searchPages(ann, "Ideeën kerst")).find((h) => h.id === noteId)?.spaceName).toBe("Privé");
    // In de lijst Gedeeld: met mij gedeeld en door mij gedeeld apart.
    const forLiv = (await sharedNotes(liv)).items.find((i) => i.id === noteId)!;
    expect(isGedeeldMetMij(forLiv)).toBe(true);
    expect(isDoorMijGedeeld({ source: "notes", sharedWith: ["Liv"] })).toBe(true);
    expect(isDoorMijGedeeld({ source: "notes", sharedWith: [] })).toBe(false);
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

  it("gedeelde pagina's en borden staan bij wie ze deelde, met dezelfde rechten als de zijbalk (NT-4)", async () => {
    const { createPage } = await import("@/lib/access");
    const { createDatabase } = await import("@/lib/databases");
    const spaceId = (await getSidebar(ann)).privateSpace!.space.id;
    const pagina = await createPage(ann, { spaceId, title: "Draaiboek" });
    const bord = await createDatabase(ann, { spaceId }, { title: "Planning", template: "bord" });
    const geheim = await createPage(ann, { spaceId, title: "Alleen van Ann" });
    for (const p of [pagina, bord]) await runTool(ann, "share_page", { pageId: p.id, person: liv.id, level: "read" });
    const { paginas, items } = await sharedNotes(liv);
    expect(paginas.map((p) => [p.title, p.soort, p.owner.name]).sort()).toEqual([["Draaiboek", "pagina", "Ann"], ["Planning", "bord", "Ann"]]);
    expect(paginas.some((p) => p.id === geheim.id)).toBe(false);
    // Een notitie staat bij de notities, niet nog eens bij de pagina's.
    expect(items.map((i) => i.id)).toContain(noteId);
    expect(paginas.map((p) => p.id)).not.toContain(noteId);
    // Ook via de API, onder dezelfde collega.
    const viaApi = (await listNotes(liv)) as unknown as { sharedWithMe: { sharedBy: string; pages: { title: string; type: string }[] }[] };
    expect(viaApi.sharedWithMe.find((c) => c.sharedBy === "Ann")?.pages.map((p) => p.type).sort()).toEqual(["board", "page"]);
    // Ann ziet hier niets van zichzelf, en na stoppen is het bij Liv weg.
    expect((await sharedNotes(ann)).paginas).toEqual([]);
    await runTool(ann, "unshare_page", { pageId: pagina.id, person: liv.id });
    expect((await sharedNotes(liv)).paginas.map((p) => p.title)).toEqual(["Planning"]);
  });

  it("de melding na delen noemt de plek waar je collega het vindt (besluit 33)", async () => {
    const { createPage } = await import("@/lib/access");
    const { createSharedSpace, setSharedSpaceMember } = await import("@/lib/spaces");
    const { plekVoorCollega } = await import("@/lib/gedeeld");
    const { zetLab } = await import("@/lib/labs");
    const eigen = await createPage(ann, { spaceId: (await getSidebar(ann)).privateSpace!.space.id, title: "Voor Liv" });
    expect(await plekVoorCollega(ann, liv.id, noteId)).toBe("Gedeeld in Notities & taken");
    expect(await plekVoorCollega(ann, liv.id, eigen.id)).toBe("Gedeeld met mij");
    // In een team waar Liv in zit, vindt ze hem gewoon bij dat team.
    const baas = { ...ann, isAdmin: true };
    const team = await createSharedSpace(baas, "Campagneteam");
    const vanTeam = await createPage(ann, { spaceId: team.id, title: "Van het team" });
    expect(await plekVoorCollega(ann, liv.id, vanTeam.id)).toBe("Gedeeld met mij");
    await setSharedSpaceMember(ann, team.id, liv.id, "edit");
    expect(await plekVoorCollega(ann, liv.id, vanTeam.id)).toBe("Campagneteam");
    // Met de nieuwe Notities staat alles onder de naam van wie het deelde, ook een lijst.
    await zetLab(baas, "alleen-notities", { fase: "testers", testers: [liv.id] });
    for (const p of [noteId, eigen.id, undefined]) expect(await plekVoorCollega(ann, liv.id, p)).toBe("Gedeeld met mij › Ann");
    await zetLab(baas, "alleen-notities", { fase: "uit", testers: [] });
  });

  it("stoppen met delen", async () => {
    await runTool(ann, "unshare_page", { pageId: noteId, person: liv.id });
    await expect(getPageAccess(liv, noteId)).rejects.toThrow();
  });
});
