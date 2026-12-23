import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { addComment, listComments } from "@/lib/comments";
import { listNotifications, markRead, markUnread, setSaved, unreadPerTab } from "@/lib/notifications";
import { notificationHref } from "@/lib/notification-text";
import { runTool } from "@/lib/api/tools";

/** 4.5: de inbox met tabbladen, bewaren, ongelezen maken en direct antwoorden. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `inb-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, board: string, row: string;

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ann, board, bob.id, "comment");
  const schema = (await getDatabase(ann, board)).schema;
  const eigenaar = schema.properties.find((p) => p.type === "person")!;
  row = (await createRow(ann, board, { title: "Zomeractie" })).id;
  await addComment(ann, row, { body: "@Bob kun jij hiernaar kijken?", mentions: [bob.id] });
  await updateRow(ann, row, { props: { [eigenaar.id]: [bob.id] } });
});

describe("inbox", () => {
  it("tabbladen: alles, genoemd en toegewezen, met tellers", async () => {
    const all = await listNotifications(bob, 40, { tab: "all" });
    expect(all.map((n) => n.kind)).toEqual(expect.arrayContaining(["mention", "assigned", "share"]));
    expect((await listNotifications(bob, 40, { tab: "mentions" })).map((n) => n.kind)).toEqual(["mention"]);
    expect((await listNotifications(bob, 40, { tab: "assigned" })).map((n) => n.kind)).toEqual(["assigned"]);
    const counts = await unreadPerTab(bob);
    expect(counts).toMatchObject({ mentions: 1, assigned: 1, saved: 0 });
    expect(counts.all).toBeGreaterThanOrEqual(3);
  });

  it("een melding over een item opent het itempaneel op het bord; op een update kun je antwoorden", async () => {
    const [mention] = await listNotifications(bob, 40, { tab: "mentions" });
    expect(mention!.itemOf).toBe(board);
    expect(mention!.canReply).toBe(true);
    expect(notificationHref(mention!)).toBe(`/p/${board}?item=${row}`);
    const [assigned] = await listNotifications(bob, 40, { tab: "assigned" });
    expect(assigned!.canReply).toBe(false);

    await addComment(bob, row, { body: "Doe ik morgen.", parentId: String(mention!.details!.commentId) });
    const thread = (await listComments(ann, row)).threads.find((th) => th.body.startsWith("@Bob"))!;
    expect(thread.replies.map((r) => r.body)).toEqual(["Doe ik morgen."]);
  });

  it("bewaren, ongelezen maken en alleen ongelezen", async () => {
    const [mention] = await listNotifications(bob, 40, { tab: "mentions" });
    await setSaved(bob, mention!.id, true);
    // Geeft precies terug wat nu gelezen werd (voor Ongedaan maken), en een tweede keer dus niets.
    const net = await markRead(bob);
    expect(net.length).toBeGreaterThan(0);
    expect(await markRead(bob)).toEqual([]);
    expect(await listNotifications(bob, 40, { unreadOnly: true })).toEqual([]);
    const saved = await listNotifications(bob, 40, { tab: "saved" });
    expect(saved.map((n) => [n.id, n.saved, n.read])).toEqual([[mention!.id, true, true]]);
    expect(await unreadPerTab(bob)).toEqual({ all: 0, mentions: 0, assigned: 0, saved: 1 });
    await markUnread(bob, [mention!.id]);
    expect(await unreadPerTab(bob)).toEqual({ all: 1, mentions: 1, assigned: 0, saved: 1 });
    expect((await listNotifications(bob, 40, { unreadOnly: true })).map((n) => n.id)).toEqual([mention!.id]);
    await expect(setSaved(ann, mention!.id, false)).rejects.toThrow(/bestaat niet/);
  });

  it("via de API en de MCP", async () => {
    const r = (await runTool(bob, "list_notifications", { tab: "saved" })) as { counts: { saved: number }; items: { id: string }[] };
    expect(r.counts.saved).toBe(1);
    await runTool(bob, "update_notification", { id: r.items[0]!.id, saved: false, read: true });
    expect(await listNotifications(bob, 40, { tab: "saved" })).toEqual([]);
    expect((await unreadPerTab(bob)).all).toBe(0);
  });
});
