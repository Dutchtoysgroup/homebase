import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import {
  AccessError,
  createPage,
  ensurePrivateSpace,
  getPageAccess,
  getSidebar,
  pageSharePreview,
  pageSharing,
  sharePage,
  sharePageWithTeam,
  unsharePageWithTeam,
  upsertUserFromLogin,
  type CurrentUser,
} from "@/lib/access";
import { setSharedSpaceMember, trashSharedSpace } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { createDatabase } from "@/lib/databases";
import { runTool } from "@/lib/api/tools";
import { addNote, listNotes } from "@/lib/notes";

const stamp = Date.now();
const mk = async (tag: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: `team-${tag}-${stamp}`, email: `team-${tag}-${stamp}@test.local`, name: `${tag[0]!.toUpperCase()}${tag.slice(1)} Test` });
  return { id: u.id, isAdmin: false, active: true, name: u.name, email: u.email };
};
const levelOf = (u: CurrentUser, pageId: string) => getPageAccess(u, pageId).then((a) => a.level, () => null);

let fay: CurrentUser, noa: CurrentUser, sem: CurrentUser, buiten: CurrentUser;
let team: string;

beforeAll(async () => {
  [fay, noa, sem, buiten] = await Promise.all([mk("fay"), mk("noa"), mk("sem"), mk("buiten")]);
  // Een team over afdelingen heen: Fay maakt het, Noa is lid.
  team = (await createSharedSpace(fay, `Campagneteam ${stamp}`)).id;
  await setSharedSpaceMember(fay, team, noa.id, "edit");
});

describe("delen met een team (V2)", () => {
  it("de bordkop krijgt drie personen en twee teams, een gewone pagina alleen de telling", async () => {
    const spaceId = (await ensurePrivateSpace(fay)).id;
    const { id } = await createDatabase(fay, { spaceId }, { template: "bord" });
    const preview = async () => pageSharePreview(await getPageAccess(fay, id));
    expect(await preview()).toEqual({ count: 0, userCount: 0, grants: [], teamGrants: [] });
    for (const person of [sem, buiten, noa, await mk("els")]) await sharePage(fay, id, person.id, "read");
    const teams = [];
    for (const label of ["B", "A", "C"]) {
      const team = await createSharedSpace(fay, `${label} ${stamp}`);
      teams.push(team);
      await sharePageWithTeam(fay, id, team.id, "read");
    }
    const full = await pageSharing(fay, id);
    expect(await preview()).toEqual({
      count: 7, userCount: 4,
      grants: full.grants.slice(0, 3).map(({ userId, name }) => ({ userId, name })),
      teamGrants: full.teamGrants.slice(0, 2).map(({ name, icon }) => ({ name, icon })),
    });
    expect(await pageSharePreview(await getPageAccess(noa, id))).toBeNull();
    await trashSharedSpace(fay, teams[1]!.id);
    expect((await preview())?.count).toBe(6);
    expect((await preview())?.teamGrants.map(g => g.name)).toEqual([teams[0]!.name, teams[2]!.name]);

    const page = await createPage(fay, { spaceId });
    await sharePage(fay, page.id, sem.id, "read");
    await sharePageWithTeam(fay, page.id, team, "edit");
    expect(await pageSharePreview(await getPageAccess(fay, page.id))).toEqual({
      count: 2, userCount: 1, grants: [], teamGrants: [],
    });
  });

  it("een privé-pagina is pas zichtbaar voor het team als hij gedeeld is", async () => {
    const page = await createPage(fay, { spaceId: (await ensurePrivateSpace(fay)).id, title: "Plan Q1" });
    expect(await levelOf(noa, page.id)).toBeNull(); // privé: ook teamleden zien niets

    await sharePageWithTeam(fay, page.id, team, "edit");
    expect(await levelOf(noa, page.id)).toBe("edit");
    expect(await levelOf(buiten, page.id)).toBeNull();
    expect((await getSidebar(noa)).sharedWithMe.map((p) => p.id)).toContain(page.id);
    const [n] = await db.select().from(notifications).where(and(eq(notifications.userId, noa.id), eq(notifications.pageId, page.id)));
    expect(n?.kind).toBe("share");

    // Wie later lid wordt, kan er vanzelf bij; wie vertrekt, niet meer.
    expect(await levelOf(sem, page.id)).toBeNull();
    await setSharedSpaceMember(fay, team, sem.id, "read");
    expect(await levelOf(sem, page.id)).toBe("edit"); // het niveau van de deling, niet van het lidmaatschap
    await setSharedSpaceMember(fay, team, sem.id, null);
    expect(await levelOf(sem, page.id)).toBeNull();

    // Het hoogste niveau telt: per persoon "volledig" gaat voor "bewerken" via het team.
    await runTool(fay, "share_page", { pageId: page.id, person: noa.email, level: "full" });
    expect(await levelOf(noa, page.id)).toBe("full");
    await runTool(fay, "unshare_page", { pageId: page.id, person: noa.email });
    expect(await levelOf(noa, page.id)).toBe("edit");

    const sharing = await pageSharing(fay, page.id);
    expect(sharing.teamGrants.map((g) => g.spaceId)).toEqual([team]);
    expect(sharing.teams.map((x) => x.id)).not.toContain(team);

    await unsharePageWithTeam(fay, page.id, team);
    expect(await levelOf(noa, page.id)).toBeNull();
  });

  it("delen kan alleen met een team waar je zelf lid van bent", async () => {
    const page = await createPage(buiten, { spaceId: (await ensurePrivateSpace(buiten)).id, title: "Van buiten" });
    await expect(sharePageWithTeam(buiten, page.id, team, "read")).rejects.toBeInstanceOf(AccessError);
    await expect(runTool(buiten, "share_page", { pageId: page.id, team: `Campagneteam ${stamp}`, level: "read" })).rejects.toThrow(/Geen team/);
    // En alleen als je de pagina zelf mag delen.
    const own = await createPage(fay, { spaceId: (await ensurePrivateSpace(fay)).id, title: "Van Fay" });
    await expect(sharePageWithTeam(noa, own.id, team, "read")).rejects.toBeInstanceOf(AccessError);
  });

  it("een notitie delen met een team: de leden zien hem onder Gedeeld, de maker ziet de teamnaam", async () => {
    const note = await addNote(fay, { title: "Ideeën voor de winteractie" });
    await runTool(fay, "share_page", { pageId: note.id, team: `Campagneteam ${stamp}`, level: "comment" });
    const shared = await listNotes(noa, { list: "Gedeeld" });
    expect(shared.notes.map((n) => n.id)).toContain(note.id);
    const mine = await listNotes(fay);
    expect(mine.notes.find((n) => n.id === note.id)?.sharedWith).toEqual([`Team Campagneteam ${stamp}`]);
  });
});
