import { beforeAll, describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { addComment, deleteComment, editComment, listComments, openThreadCounts, setResolved } from "@/lib/comments";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { listNotifications } from "@/lib/notifications";
import type { DbSchema } from "@/lib/db-model";

let fay: CurrentUser, nikita: CurrentUser, sam: CurrentUser, ruud: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: null, email: `r-fay-${stamp}@test.local`, name: `Fay ${stamp}` }));
  nikita = cu(await upsertUserFromLogin({ entraOid: null, email: `r-nikita-${stamp}@test.local`, name: `Nikita ${stamp}` }));
  sam = cu(await upsertUserFromLogin({ entraOid: null, email: `r-sam-${stamp}@test.local`, name: `Sam ${stamp}` }));
  ruud = cu(await upsertUserFromLogin({ entraOid: null, email: `r-ruud-${stamp}@test.local`, name: `Ruud ${stamp}` }));
});

const priv = async (u: CurrentUser) => ({ spaceId: (await ensurePrivateSpace(u)).id });

describe("reacties op pagina's", () => {
  it("gesprekken met antwoorden, vermeldingen en meldingen", async () => {
    const page = await createPage(fay, { ...(await priv(fay)), title: "Campagne" });
    await sharePage(fay, page.id, nikita.id, "comment");
    await sharePage(fay, page.id, ruud.id, "read");

    // Sam kan de pagina niet openen: noemen telt niet mee.
    const first = await addComment(fay, page.id, { body: `Kijk even @Nikita en @Sam`, mentions: [nikita.id, sam.id] });
    const mention = (await listNotifications(nikita)).find((n) => n.kind === "mention" && n.pageId === page.id);
    expect(mention?.details).toMatchObject({ comment: true, commentId: first.id });
    expect((await listNotifications(sam)).some((n) => n.pageId === page.id)).toBe(false);

    // Nikita antwoordt: Fay (in het gesprek) krijgt een melding.
    await addComment(nikita, page.id, { body: "Doe ik!", parentId: first.id });
    expect((await listNotifications(fay)).some((n) => n.kind === "comment" && n.pageId === page.id && n.details?.reply)).toBe(true);

    const list = await listComments(ruud, page.id);
    expect(list.canComment).toBe(false);
    expect(list.threads).toHaveLength(1);
    expect(list.threads[0].replies.map((r) => r.body)).toEqual(["Doe ik!"]);
    expect(list.people[nikita.id]).toBe(nikita.name);

    // Alleen lezen = niet reageren.
    await expect(addComment(ruud, page.id, { body: "Mag ik?" })).rejects.toBeInstanceOf(AccessError);
  });

  it("aanpassen, oplossen en verwijderen met de juiste rechten", async () => {
    const page = await createPage(fay, { ...(await priv(fay)), title: "Notulen" });
    await sharePage(fay, page.id, nikita.id, "comment");
    const c = await addComment(nikita, page.id, { body: "Eerste versie" });

    await expect(editComment(fay, c.id, { body: "Overschreven" })).rejects.toBeInstanceOf(AccessError);
    await editComment(nikita, c.id, { body: "Tweede versie" });
    let [t] = (await listComments(fay, page.id)).threads;
    expect(t).toMatchObject({ body: "Tweede versie", canEdit: false, canDelete: true });
    expect(t.editedAt).not.toBeNull();

    await setResolved(fay, c.id, true);
    [t] = (await listComments(fay, page.id)).threads;
    expect(t.resolvedAt).not.toBeNull();
    expect(t.resolvedByName).toBe(fay.name);

    // Een antwoord opent het gesprek weer.
    await addComment(fay, page.id, { body: "Toch nog iets", parentId: c.id });
    [t] = (await listComments(fay, page.id)).threads;
    expect(t.resolvedAt).toBeNull();

    // Nikita mag Livs antwoord niet weghalen; Fay (volledige toegang) mag alles.
    await expect(deleteComment(nikita, t.replies[0].id)).rejects.toBeInstanceOf(AccessError);
    await deleteComment(fay, c.id);
    expect((await listComments(fay, page.id)).threads).toHaveLength(0);
  });

  it("updates op een item: wie erop staat volgt het, en het bord telt open gesprekken", async () => {
    const board = await createDatabase(fay, { spaceId: (await ensurePrivateSpace(fay)).id }, { template: "bord", title: "Planning" });
    await sharePage(fay, board.id, nikita.id, "edit");
    const schema = (await getDatabase(fay, board.id)).schema as DbSchema;
    const personProp = schema.properties.find((p) => p.type === "person");
    expect(personProp).toBeDefined();
    const row = await createRow(fay, board.id, { title: "Video", props: { [personProp!.id]: [nikita.id] } });

    await addComment(fay, row.id, { body: "Script staat klaar" });
    expect((await listNotifications(nikita)).some((n) => n.kind === "comment" && n.pageId === row.id)).toBe(true);
    expect(await openThreadCounts([row.id])).toEqual({ [row.id]: 1 });
    expect((await getDatabase(nikita, board.id)).commentCounts).toEqual({ [row.id]: 1 });
  });
});
