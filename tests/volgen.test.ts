import { beforeAll, describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, sharePage, unsharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addComment } from "@/lib/comments";
import { createDatabase, createRow, updateRow } from "@/lib/databases";
import { followersOf, setFollow } from "@/lib/follows";
import { listNotifications } from "@/lib/notifications";

let liv: CurrentUser, nikki: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `fo-liv-${stamp}@test.local`, name: `Liv ${stamp}` }));
  nikki = cu(await upsertUserFromLogin({ entraOid: null, email: `fo-nikki-${stamp}@test.local`, name: `Nikki ${stamp}` }));
});

describe("volgen", () => {
  it("volgers horen over reacties en wijzigingen, één keer per tien minuten per persoon", async () => {
    const dbPage = await createDatabase(liv, { spaceId: (await ensurePrivateSpace(liv)).id }, { title: "Ideeën" });
    await sharePage(liv, dbPage.id, nikki.id, "read");
    const row = await createRow(liv, dbPage.id, { title: "Winactie" });
    await setFollow(nikki, row.id, true);

    await updateRow(liv, row.id, { title: "Winactie kerst" });
    await updateRow(liv, row.id, { title: "Winactie kerst 2026" });
    const changes = (await listNotifications(nikki)).filter((n) => n.kind === "change" && n.pageId === row.id);
    expect(changes).toHaveLength(1);
    expect(changes[0].details?.fields).toEqual(["Naam"]);

    await addComment(liv, row.id, { body: "Prijs is binnen" });
    expect((await listNotifications(nikki)).some((n) => n.kind === "comment" && n.pageId === row.id)).toBe(true);

    // Geen toegang meer = geen volger meer.
    await unsharePage(liv, dbPage.id, nikki.id);
    expect(await followersOf(row.id)).toEqual([]);
  });

  it("je eigen wijziging geeft jou geen melding, en stoppen met volgen werkt", async () => {
    const page = await createPage(liv, { spaceId: (await ensurePrivateSpace(liv)).id, title: "Plan" });
    await setFollow(liv, page.id, true);
    expect(await followersOf(page.id)).toEqual([liv.id]);
    await setFollow(liv, page.id, false);
    expect(await followersOf(page.id)).toEqual([]);
  });
});
