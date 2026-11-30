import { beforeAll, describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { addComment, deleteComment, editComment, listComments, openThreadCounts, setResolved } from "@/lib/comments";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { listNotifications } from "@/lib/notifications";
import type { DbSchema } from "@/lib/db-model";

let liv: CurrentUser, nikki: CurrentUser, sam: CurrentUser, ruud: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `r-liv-${stamp}@test.local`, name: `Liv ${stamp}` }));
  nikki = cu(await upsertUserFromLogin({ entraOid: null, email: `r-nikki-${stamp}@test.local`, name: `Nikki ${stamp}` }));
  sam = cu(await upsertUserFromLogin({ entraOid: null, email: `r-sam-${stamp}@test.local`, name: `Sam ${stamp}` }));
  ruud = cu(await upsertUserFromLogin({ entraOid: null, email: `r-ruud-${stamp}@test.local`, name: `Ruud ${stamp}` }));
});

const priv = async (u: CurrentUser) => ({ spaceId: (await ensurePrivateSpace(u)).id });

describe("reacties op pagina's", () => {
  it("gesprekken met antwoorden, vermeldingen en meldingen", async () => {
    const page = await createPage(liv, { ...(await priv(liv)), title: "Campagne" });
    await sharePage(liv, page.id, nikki.id, "comment");
    await sharePage(liv, page.id, ruud.id, "read");

    // Sam kan de pagina niet openen: noemen telt niet mee.
    const first = await addComment(liv, page.id, { body: `Kijk even @Nikki en @Sam`, mentions: [nikki.id, sam.id] });
    const mention = (await listNotifications(nikki)).find((n) => n.kind === "mention" && n.pageId === page.id);
    expect(mention?.details).toMatchObject({ comment: true, commentId: first.id });
    expect((await listNotifications(sam)).some((n) => n.pageId === page.id)).toBe(false);

    // Nikki antwoordt: Liv (in het gesprek) krijgt een melding.
    await addComment(nikki, page.id, { body: "Doe ik!", parentId: first.id });
    expect((await listNotifications(liv)).some((n) => n.kind === "comment" && n.pageId === page.id && n.details?.reply)).toBe(true);

    const list = await listComments(ruud, page.id);
    expect(list.canComment).toBe(false);
    expect(list.threads).toHaveLength(1);
    expect(list.threads[0].replies.map((r) => r.body)).toEqual(["Doe ik!"]);
    expect(list.people[nikki.id]).toBe(nikki.name);

    // Alleen lezen = niet reageren.
    await expect(addComment(ruud, page.id, { body: "Mag ik?" })).rejects.toBeInstanceOf(AccessError);
  });

  it("aanpassen, oplossen en verwijderen met de juiste rechten", async () => {
    const page = await createPage(liv, { ...(await priv(liv)), title: "Notulen" });
    await sharePage(liv, page.id, nikki.id, "comment");
    const c = await addComment(nikki, page.id, { body: "Eerste versie" });

    await expect(editComment(liv, c.id, { body: "Overschreven" })).rejects.toBeInstanceOf(AccessError);
    await editComment(nikki, c.id, { body: "Tweede versie" });
    let [t] = (await listComments(liv, page.id)).threads;
    expect(t).toMatchObject({ body: "Tweede versie", canEdit: false, canDelete: true });
    expect(t.editedAt).not.toBeNull();

    await setResolved(liv, c.id, true);
    [t] = (await listComments(liv, page.id)).threads;
    expect(t.resolvedAt).not.toBeNull();
    expect(t.resolvedByName).toBe(liv.name);

    // Een antwoord opent het gesprek weer.
    await addComment(liv, page.id, { body: "Toch nog iets", parentId: c.id });
    [t] = (await listComments(liv, page.id)).threads;
    expect(t.resolvedAt).toBeNull();

    // Nikki mag Livs antwoord niet weghalen; Liv (volledige toegang) mag alles.
    await expect(deleteComment(nikki, t.replies[0].id)).rejects.toBeInstanceOf(AccessError);
    await deleteComment(liv, c.id);
    expect((await listComments(liv, page.id)).threads).toHaveLength(0);
  });

  it("updates op een item: wie erop staat volgt het, en het bord telt open gesprekken", async () => {
    const board = await createDatabase(liv, { spaceId: (await ensurePrivateSpace(liv)).id }, { template: "bord", title: "Planning" });
    await sharePage(liv, board.id, nikki.id, "edit");
    const schema = (await getDatabase(liv, board.id)).schema as DbSchema;
    const personProp = schema.properties.find((p) => p.type === "person");
    expect(personProp).toBeDefined();
    const row = await createRow(liv, board.id, { title: "Video", props: { [personProp!.id]: [nikki.id] } });

    await addComment(liv, row.id, { body: "Script staat klaar" });
    expect((await listNotifications(nikki)).some((n) => n.kind === "comment" && n.pageId === row.id)).toBe(true);
    expect(await openThreadCounts([row.id])).toEqual({ [row.id]: 1 });
    expect((await getDatabase(nikki, board.id)).commentCounts).toEqual({ [row.id]: 1 });
  });
});
