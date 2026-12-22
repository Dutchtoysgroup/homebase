import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { addComment, listComments } from "@/lib/comments";
import { markReadForComments } from "@/lib/notifications";
import { runNotificationMails, setNotificationMail } from "@/lib/notification-mail";
import { runTool } from "@/lib/api/tools";

/**
 * Besluit 1 (IB-3, IB-4): gelezen volgt wat je doet. Zie je in de app de updates van een item, of antwoord je, dan
 * zijn jouw meldingen over updates op dat item gelezen, en komt er geen mail meer over. Open je het item, dan ook de
 * toewijzing. Meldingen van anderen en over andere items (ook subitems) blijven. De API zet bij lezen niets op gelezen.
 */

let current: CurrentUser;
const deferred: Promise<unknown>[] = [];
vi.mock("@/lib/session", () => ({ requireUser: async () => current, requireRealUser: async () => current }));
vi.mock("@/auth", () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<unknown>) => void deferred.push(fn()) }));

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `glz-${name}-${stamp}@test.local`, name: `${name} ${stamp}` });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, cas: CurrentUser;
let board: string, x: string, y: string, sub: string;

/** De ongelezen meldingen van iemand over deze items, als "soort@item". */
async function unread(user: CurrentUser) {
  const names = new Map([[x, "x"], [y, "y"], [sub, "sub"]]);
  const rows = await db.select({ kind: notifications.kind, pageId: notifications.pageId, readAt: notifications.readAt }).from(notifications)
    .where(and(eq(notifications.userId, user.id), inArray(notifications.pageId, [x, y, sub])));
  return rows.filter((n) => !n.readAt).map((n) => `${n.kind}@${names.get(n.pageId!)}`).sort();
}

beforeAll(async () => {
  [ann, bob, cas] = await Promise.all([cu("Ann"), cu("Bob"), cu("Cas")]);
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ann, board, bob.id, "comment");
  await sharePage(ann, board, cas.id, "comment");
  const person = (await getDatabase(ann, board)).schema.properties.find((p) => p.type === "person")!;
  x = (await createRow(ann, board, { title: "Black Friday nabeschouwing" })).id;
  y = (await createRow(ann, board, { title: "Zomeractie" })).id;
  sub = (await addSubitem(ann, x, { title: "Cijfers verzamelen" })).id;
  // Bob staat op x en y: toewijzing, en een nieuwe update op x is voor hem.
  await updateRow(ann, x, { props: { [person.id]: [bob.id] } });
  await updateRow(ann, y, { props: { [person.id]: [bob.id] } });
  await addComment(ann, x, { body: "Eerste cijfers staan erin." });
  await addComment(ann, x, { body: "@Bob @Cas kunnen jullie meelezen?", mentions: [bob.id, cas.id] });
  await addComment(ann, y, { body: "@Bob wat vind jij?", mentions: [bob.id] });
  await addComment(ann, sub, { body: "@Bob hier ook even kijken", mentions: [bob.id] });
});

describe("gelezen volgt wat je doet", () => {
  it("vooraf: alles ongelezen", async () => {
    expect(await unread(bob)).toEqual(["assigned@x", "assigned@y", "comment@x", "mention@sub", "mention@x", "mention@y"]);
    expect(await unread(cas)).toEqual(["mention@x"]);
  });

  it("de API leest zonder iets op gelezen te zetten", async () => {
    await runTool(bob, "list_comments", { pageId: x });
    await runTool(bob, "get_page", { pageId: x });
    expect(await unread(bob)).toHaveLength(6);
  });

  it("updates van een item zien: alleen jouw update-meldingen over dat item zijn gelezen", async () => {
    const { listCommentsAction } = await import("@/app/actions");
    current = bob;
    const r = await listCommentsAction(x);
    expect(r.ok && r.readNotifications).toBe(2);
    // Toewijzing, ander item, subitem: blijven. Cas zag niets.
    expect(await unread(bob)).toEqual(["assigned@x", "assigned@y", "mention@sub", "mention@y"]);
    expect(await unread(cas)).toEqual(["mention@x"]);
    // "Gezien door" Bob.
    expect((await listComments(ann, x)).threads.at(-1)!.seenBy).toContain(bob.name);
    // Een tweede keer: niets meer te doen.
    const again = await listCommentsAction(x);
    expect(again.ok && again.readNotifications).toBe(0);
  });

  it("een item openen: de toewijzing is gelezen", async () => {
    const { getItemPanel } = await import("@/app/actions");
    current = bob;
    const r = await getItemPanel(x);
    expect(r.ok && r.readNotifications).toBe(1);
    expect(await unread(bob)).toEqual(["assigned@y", "mention@sub", "mention@y"]);
  });

  it("antwoorden in de app: de update-meldingen over dat item zijn gelezen", async () => {
    const { addCommentAction } = await import("@/app/actions");
    const thread = (await listComments(ann, y)).threads[0]!;
    current = bob;
    const r = await addCommentAction(y, { body: "Goed plan.", parentId: thread.id });
    await Promise.all(deferred);
    expect(r.ok && r.readNotifications).toBe(1);
    expect(await unread(bob)).toEqual(["assigned@y", "mention@sub"]);
    // Ann krijgt gewoon een melding van het antwoord.
    const annUnread = await db.select({ kind: notifications.kind }).from(notifications)
      .where(and(eq(notifications.userId, ann.id), eq(notifications.pageId, y), eq(notifications.actorId, bob.id)));
    expect(annUnread.map((n) => n.kind)).toEqual(["comment"]);
  });

  it("antwoorden via de API laat gelezen met rust", async () => {
    await addComment(ann, y, { body: "Nog een vraag?" });
    expect(await unread(bob)).toEqual(["assigned@y", "comment@y", "mention@sub"]);
    await runTool(bob, "add_comment", { pageId: y, body: "Via de API." });
    expect(await unread(bob)).toEqual(["assigned@y", "comment@y", "mention@sub"]);
  });

  it("Bijgelezen in de terugblik: alleen de meldingen over de updates die erin stonden", async () => {
    const vraag = (await listComments(ann, y)).threads.find((th) => th.body === "Nog een vraag?")!;
    expect(await markReadForComments(cas, [vraag.id])).toBe(0); // niet van Cas
    expect(await markReadForComments(bob, [vraag.id])).toBe(1);
    expect(await unread(bob)).toEqual(["assigned@y", "mention@sub"]);
  });

  it("de mailronde stuurt niets over gelezen meldingen", async () => {
    // Alles van dit bord oud genoeg voor een mail; eerdere mails tellen niet mee.
    await db.update(notifications).set({ createdAt: new Date(Date.now() - 12 * 60_000), mailedAt: null })
      .where(and(inArray(notifications.userId, [bob.id, cas.id]), inArray(notifications.pageId, [x, y, sub])));
    // Mail staat standaard uit; Bob en Cas zetten hem aan.
    for (const u of [bob, cas]) await setNotificationMail(u, { mention: true, comment: true, assigned: true });
    const sent: { to: string; text: string }[] = [];
    await runNotificationMails(new Date(), { send: async (to, m) => void sent.push({ to, text: m.text }) });
    const toBob = sent.filter((m) => m.to === bob.email);
    expect(toBob).toHaveLength(1);
    // Wel: het subitem en de toewijzing op y. Niet: de gelezen updates op x en y.
    expect(toBob[0]!.text).toContain("Cijfers verzamelen");
    expect(toBob[0]!.text).not.toContain("kunnen jullie meelezen");
    expect(toBob[0]!.text).not.toContain("wat vind jij");
    expect(toBob[0]!.text).not.toContain("Nog een vraag");
    // Cas las niets: die krijgt haar vermelding op x gewoon.
    expect(sent.filter((m) => m.to === cas.email).map((m) => m.text).join()).toContain("kunnen jullie meelezen");
  });
});
