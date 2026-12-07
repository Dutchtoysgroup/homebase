import { beforeAll, describe, expect, it } from "vitest";
import { getPageAccess, pageSharing, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addNote } from "@/lib/notes";
import { getRowContext, updateRow } from "@/lib/databases";
import { listNotifications } from "@/lib/notifications";
import { notificationHref } from "@/lib/notification-text";
import { runTool } from "@/lib/api/tools";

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
    // De melding opent de notitie zelf, niet de lijst van Ann.
    const n = (await listNotifications(liv, 10)).find((x) => x.kind === "share" && x.pageId === noteId)!;
    expect(notificationHref(n)).toBe(`/p/${noteId}`);
    const s = (await runTool(ann, "get_page_sharing", { pageId: noteId })) as Awaited<ReturnType<typeof pageSharing>>;
    expect(s.grants).toEqual([{ userId: liv.id, name: "Liv", level: "edit" }]);
    expect(s.colleagues.map((c) => c.id)).not.toContain(liv.id);
  });

  it("stoppen met delen", async () => {
    await runTool(ann, "unshare_page", { pageId: noteId, person: liv.id });
    await expect(getPageAccess(liv, noteId)).rejects.toThrow();
  });
});
