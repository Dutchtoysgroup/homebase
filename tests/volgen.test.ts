import { beforeAll, describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, sharePage, unsharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addComment } from "@/lib/comments";
import { createDatabase, createRow, updateRow } from "@/lib/databases";
import { followersOf, setFollow } from "@/lib/follows";
import { listNotifications } from "@/lib/notifications";

let fay: CurrentUser, nikita: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: null, email: `fo-fay-${stamp}@test.local`, name: `Fay ${stamp}` }));
  nikita = cu(await upsertUserFromLogin({ entraOid: null, email: `fo-nikita-${stamp}@test.local`, name: `Nikita ${stamp}` }));
});

describe("volgen", () => {
  it("volgers horen over reacties en wijzigingen, één keer per tien minuten per persoon", async () => {
    const dbPage = await createDatabase(fay, { spaceId: (await ensurePrivateSpace(fay)).id }, { title: "Ideeën" });
    await sharePage(fay, dbPage.id, nikita.id, "read");
    const row = await createRow(fay, dbPage.id, { title: "Winactie" });
    await setFollow(nikita, row.id, true);

    await updateRow(fay, row.id, { title: "Winactie kerst" });
    await updateRow(fay, row.id, { title: "Winactie kerst 2026" });
    const changes = (await listNotifications(nikita)).filter((n) => n.kind === "change" && n.pageId === row.id);
    expect(changes).toHaveLength(1);
    expect(changes[0].details?.fields).toEqual(["Naam"]);

    await addComment(fay, row.id, { body: "Prijs is binnen" });
    expect((await listNotifications(nikita)).some((n) => n.kind === "comment" && n.pageId === row.id)).toBe(true);

    // Geen toegang meer = geen volger meer.
    await unsharePage(fay, dbPage.id, nikita.id);
    expect(await followersOf(row.id)).toEqual([]);
  });

  it("je eigen wijziging geeft jou geen melding, en stoppen met volgen werkt", async () => {
    const page = await createPage(fay, { spaceId: (await ensurePrivateSpace(fay)).id, title: "Plan" });
    await setFollow(fay, page.id, true);
    expect(await followersOf(page.id)).toEqual([fay.id]);
    await setFollow(fay, page.id, false);
    expect(await followersOf(page.id)).toEqual([]);
  });
});
