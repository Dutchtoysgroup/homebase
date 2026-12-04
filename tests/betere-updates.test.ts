import { beforeAll, describe, expect, it } from "vitest";
import { createPage, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addComment, listComments, markUpdatesSeen, setPinned, toggleLike } from "@/lib/comments";
import { createSharedSpace, setSharedSpaceMember } from "@/lib/spaces";
import { listNotifications } from "@/lib/notifications";
import { mentionTargets } from "@/lib/search";
import { runTool } from "@/lib/api/tools";

/** 4.5: updates met een duim omhoog, vastzetten, gezien door en @team. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `upd-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, cas: CurrentUser, dirk: CurrentUser, team: string, page: string;

beforeAll(async () => {
  [ann, bob, cas, dirk] = await Promise.all([cu("Ann"), cu("Bob"), cu("Cas"), cu("Dirk")]);
  team = (await createSharedSpace(ann, `Social ${stamp}`)).id;
  await setSharedSpaceMember(ann, team, bob.id, "edit");
  await setSharedSpaceMember(ann, team, cas.id, "comment");
  page = (await createPage(ann, { spaceId: team, title: "Lancering" })).id;
  // Dirk zit niet in het team maar kan de pagina wel lezen.
  await sharePage(ann, page, dirk.id, "read");
});

describe("betere updates", () => {
  it("@team: alle leden die de pagina kunnen openen krijgen een melding, zonder dubbele", async () => {
    const found = await mentionTargets(ann, "social", page);
    expect(found.teams).toEqual([{ id: team, name: `Social ${stamp}`, members: 2 }]);
    expect((await mentionTargets(dirk, "social", page)).teams).toEqual([]);

    await addComment(ann, page, { body: `@Bob en @Social ${stamp}: wie pakt dit?`, mentions: [bob.id], teams: [team] });
    const forBob = await listNotifications(bob, 10, { tab: "mentions" });
    const forCas = await listNotifications(cas, 10, { tab: "mentions" });
    expect(forBob).toHaveLength(1);
    expect(forBob[0]!.details?.team).toBeUndefined();
    expect(forCas).toHaveLength(1);
    expect(forCas[0]!.details?.team).toBe(`Social ${stamp}`);
    expect(await listNotifications(dirk, 10, { tab: "mentions" })).toHaveLength(0);
    expect(await listNotifications(ann, 10)).toHaveLength(0);

    // Dirk zit niet in het team en kan het dus ook niet noemen.
    const dirkPage = (await createPage(ann, { spaceId: team, title: "Leesvoer" })).id;
    await sharePage(ann, dirkPage, dirk.id, "comment");
    await addComment(dirk, dirkPage, { body: "@Social hallo", teams: [team] });
    expect((await listNotifications(cas, 10, { tab: "mentions" })).length).toBe(1);

    const list = await listComments(bob, page);
    expect(list.threads[0]!.teams).toEqual([team]);
    expect(list.people[team]).toBe(`Social ${stamp}`);
  });

  it("duim omhoog: aan en weer uit; lezers mogen niet", async () => {
    const [thread] = (await listComments(ann, page)).threads;
    expect(await toggleLike(bob, thread!.id)).toEqual({ liked: true });
    await toggleLike(cas, thread!.id);
    let c = (await listComments(bob, page)).threads[0]!;
    expect(c.likedBy.sort()).toEqual(["Bob", "Cas"]);
    expect(c.likedByMe).toBe(true);
    expect(await toggleLike(bob, thread!.id)).toEqual({ liked: false });
    c = (await listComments(bob, page)).threads[0]!;
    expect([c.likedBy, c.likedByMe]).toEqual([["Cas"], false]);
    await expect(toggleLike(dirk, thread!.id)).rejects.toThrow(/niet reageren/);
  });

  it("gezien door: wie de updates opende na het schrijven, zonder de schrijver", async () => {
    await markUpdatesSeen(ann, page);
    await markUpdatesSeen(cas, page);
    expect((await listComments(ann, page)).threads[0]!.seenBy).toEqual(["Cas"]);
    await addComment(bob, page, { body: "Nieuw gesprek" });
    const threads = (await listComments(ann, page)).threads;
    expect(threads.find((t) => t.body === "Nieuw gesprek")!.seenBy).toEqual([]);
  });

  it("vastzetten: bovenaan, alleen met bewerkrecht, en via de MCP", async () => {
    const first = (await listComments(ann, page)).threads.find((t) => t.body.startsWith("@Bob"))!;
    expect((await listComments(ann, page)).threads[0]!.body).toBe(first.body);
    const later = (await listComments(ann, page)).threads.find((t) => t.body === "Nieuw gesprek")!;
    await expect(setPinned(cas, later.id, true)).rejects.toThrow(/bewerkrecht/);
    await runTool(bob, "pin_comment", { commentId: later.id });
    const list = await listComments(cas, page);
    expect(list.canPin).toBe(false);
    expect(list.threads[0]!).toMatchObject({ body: "Nieuw gesprek", pinnedByName: "Bob" });
    await runTool(bob, "pin_comment", { commentId: later.id, pinned: false });
    expect((await listComments(cas, page)).threads[0]!.pinnedAt).toBeNull();
    expect(await runTool(cas, "like_comment", { commentId: later.id })).toEqual({ liked: true });
    const r = (await runTool(ann, "add_comment", { pageId: page, body: `@Social ${stamp} klaar`, mentionTeams: [`social ${stamp}`] })) as { id: string };
    expect(r.id).toBeTruthy();
    await expect(runTool(dirk, "add_comment", { pageId: page, body: "x", mentionTeams: ["Social"] })).rejects.toThrow();
  });
});
