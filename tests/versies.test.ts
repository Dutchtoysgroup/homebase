import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pageVersions } from "@/db/schema";
import { createPage, ensurePrivateSpace, renamePage, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { readContent, writeContent } from "@/lib/api/content";
import { listVersions, pruneVersions, restoreVersion, versionContent } from "@/lib/versions";

let liv: CurrentUser, nikki: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `v-liv-${stamp}@test.local`, name: `Liv ${stamp}` }));
  nikki = cu(await upsertUserFromLogin({ entraOid: null, email: `v-nikki-${stamp}@test.local`, name: `Nikki ${stamp}` }));
});

/** Doen alsof de laatste versie al een kwartier oud is, zodat de volgende wijziging een nieuwe versie maakt. */
async function age(pageId: string) {
  await db.update(pageVersions).set({ createdAt: new Date(Date.now() - 15 * 60_000) }).where(eq(pageVersions.pageId, pageId));
}

describe("paginageschiedenis", () => {
  it("bewaart de stand vóór een wijziging, hoogstens eens per tien minuten", async () => {
    const page = await createPage(liv, { spaceId: (await ensurePrivateSpace(liv)).id, title: "Plan" });
    await writeContent(liv, page.id, { markdown: "Eerste opzet", mode: "replace" });
    // De eerste inhoud op een lege pagina: er was nog niets om te bewaren.
    expect((await listVersions(liv, page.id)).versions).toHaveLength(0);

    await writeContent(liv, page.id, { markdown: "Tweede opzet", mode: "replace" });
    await writeContent(liv, page.id, { markdown: "Derde opzet", mode: "replace" });
    let list = await listVersions(liv, page.id);
    expect(list.versions).toHaveLength(1);
    expect((await versionContent(liv, list.versions[0].id)).markdown).toContain("Eerste opzet");

    await age(page.id);
    await writeContent(liv, page.id, { markdown: "Vierde opzet", mode: "replace" });
    list = await listVersions(liv, page.id);
    expect(list.versions).toHaveLength(2);
    expect((await versionContent(liv, list.versions[0].id)).markdown).toContain("Derde opzet");
    expect(list.versions[0].editedByName).toBe(liv.name);
  });

  it("terugzetten: inhoud en titel terug, huidige stand blijft bewaard, alleen met bewerkrecht", async () => {
    const page = await createPage(liv, { spaceId: (await ensurePrivateSpace(liv)).id, title: "Begroting" });
    await writeContent(liv, page.id, { markdown: "Budget: 100", mode: "replace" });
    await writeContent(liv, page.id, { markdown: "Budget: 500", mode: "replace" });
    await renamePage(liv, page.id, "Begroting (nieuw)");
    const [old] = (await listVersions(liv, page.id)).versions;

    await sharePage(liv, page.id, nikki.id, "read");
    expect((await listVersions(nikki, page.id)).canRestore).toBe(false);
    await expect(restoreVersion(nikki, old.id)).rejects.toBeInstanceOf(AccessError);

    await restoreVersion(liv, old.id);
    const md = ((await readContent(liv, page.id)) as { markdown: string }).markdown;
    expect(md).toContain("Budget: 100");
    expect(md).not.toContain("500");
    const list = await listVersions(liv, page.id);
    expect(list.current.title).toBe("Begroting");
    // De stand van vlak voor het terugzetten staat bovenaan, gemarkeerd.
    expect(list.versions[0].restore).toBe(true);
    expect((await versionContent(liv, list.versions[0].id)).markdown).toContain("Budget: 500");
  });

  it("ruimt versies ouder dan 90 dagen op", async () => {
    const page = await createPage(liv, { spaceId: (await ensurePrivateSpace(liv)).id, title: "Oud" });
    await writeContent(liv, page.id, { markdown: "a", mode: "replace" });
    await writeContent(liv, page.id, { markdown: "b", mode: "replace" });
    await db.update(pageVersions).set({ createdAt: new Date(Date.now() - 91 * 86_400_000) }).where(eq(pageVersions.pageId, page.id));
    expect(await pruneVersions()).toBeGreaterThanOrEqual(1);
    expect((await listVersions(liv, page.id)).versions).toHaveLength(0);
  });
});
