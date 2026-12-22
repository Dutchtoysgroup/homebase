import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { addComment } from "@/lib/comments";
import { notify } from "@/lib/notifications";
import { boardFollowLevel, isFollowing, setBoardFollow, setFollow } from "@/lib/follows";
import { getNotificationPush, setNotificationPush } from "@/lib/notification-mail";
import { parseNotificationPush, wantsPush } from "@/lib/notification-mail-model";
import { subscribePush, pushNotifications } from "@/lib/push";
import { runTool } from "@/lib/api/tools";

/** 4.5: een bord volgen in drie standen, en meldingen per soort en kanaal. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `vlg-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, cas: CurrentUser, team: string, board: string, person: string;

const kinds = async (u: CurrentUser, pageIds: string[]) =>
  (await db.select({ kind: notifications.kind }).from(notifications).where(and(eq(notifications.userId, u.id), inArray(notifications.pageId, pageIds)))).map((n) => n.kind).sort();

beforeAll(async () => {
  [ann, bob, cas] = await Promise.all([cu("Ann"), cu("Bob"), cu("Cas")]);
  team = (await createSharedSpace(ann, `Volgen ${stamp}`)).id;
  await setSharedSpaceMember(ann, team, bob.id, "edit");
  await setSharedSpaceMember(ann, team, cas.id, "edit");
  board = (await createDatabase(ann, { spaceId: team }, { title: "Campagnes", template: "bord" })).id;
  person = (await getDatabase(ann, board)).schema.properties.find((p) => p.type === "person")!.id;
});

describe("een bord volgen", () => {
  it("standaard alleen @ en toewijzingen; Alles geeft updates en wijzigingen op elk item", async () => {
    expect(await boardFollowLevel(bob.id, board)).toBe("mentions");
    const row = await createRow(ann, board, { title: "Zomer" });
    await addComment(ann, row.id, { body: "Eerste update" });
    expect(await kinds(bob, [row.id])).toEqual([]);

    await setBoardFollow(bob, board, "all");
    expect(await isFollowing(bob.id, board)).toBe(true);
    await addComment(ann, row.id, { body: "Tweede update" });
    await updateRow(ann, row.id, { title: "Zomer 2027" });
    expect(await kinds(bob, [row.id])).toEqual(["change", "comment"]);
  });

  it("Niets: geen toewijzingen of updates, wel een persoonlijke @", async () => {
    await setBoardFollow(cas, board, "none");
    expect(await isFollowing(cas.id, board)).toBe(false);
    const row = await createRow(ann, board, { title: "Winter" });
    await updateRow(ann, row.id, { props: { [person]: [cas.id] } });
    await addComment(ann, row.id, { body: "Hoi @Cas", mentions: [cas.id] });
    expect(await kinds(cas, [row.id])).toEqual(["mention"]);
    // Terug naar de standaard: weer toegewezen worden geeft een melding.
    await runTool(cas, "follow_board", { boardId: board, level: "mentions" });
    const other = await createRow(ann, board, { title: "Lente" });
    await updateRow(ann, other.id, { props: { [person]: [cas.id] } });
    expect(await kinds(cas, [other.id])).toEqual(["assigned"]);
    expect(await runTool(cas, "follow_board", { boardId: board })).toEqual({ level: "mentions" });
  });

  it("een pagina volgen blijft gewoon werken, en Niets op een pagina kan niet", async () => {
    const page = (await createDatabase(ann, { spaceId: team }, { title: "Lijst", template: "leeg" })).id;
    await expect(setBoardFollow(bob, page, "none")).rejects.toThrow(/bord/);
    await setFollow(bob, page, true);
    expect(await isFollowing(bob.id, page)).toBe(true);
  });

  it("filtert demping en recente meldingen per persoon en per afzender", async () => {
    const item = await createRow(ann, board, { title: "Teams" });
    await setBoardFollow(cas, board, "none");
    const basis = { userIds: [ann.id, bob.id, bob.id, cas.id], actor: ann, kind: "mention" as const, pageId: item.id };
    await notify({ ...basis, details: { team: "Groep" } });
    expect(await kinds(cas, [item.id])).toEqual([]);
    await notify(basis);
    await notify({ ...basis, actor: cas });
    expect(await kinds(ann, [item.id])).toEqual(["mention"]);
    expect(await kinds(bob, [item.id])).toEqual(["mention", "mention"]);
    expect(await kinds(cas, [item.id])).toEqual(["mention"]);
    await setBoardFollow(cas, board, "mentions");
  });
});

describe("meldingen per kanaal", () => {
  it("standaard alles als push; per soort uit te zetten", async () => {
    const prefs = parseNotificationPush(null);
    expect(prefs.mention && prefs.change && prefs.reminder).toBe(true);
    expect(wantsPush({ ...prefs, comment: false }, "comment")).toBe(false);
    expect(wantsPush({ ...prefs, comment: false }, "boardOwner")).toBe(true);
    await setNotificationPush(bob, { comment: false });
    expect((await getNotificationPush(bob)).comment).toBe(false);
    const viaApi = (await runTool(bob, "get_settings", {})) as { notificationPush: Record<string, boolean> };
    expect(viaApi.notificationPush.comment).toBe(false);
  });

  it("een uitgezette soort gaat niet als push, wel in de inbox", async () => {
    await subscribePush(bob, { endpoint: `https://fcm.googleapis.com/fcm/send/vlg-${stamp}`, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } }, "Chrome/1 Windows");
    const row = await createRow(ann, board, { title: "Herfst" });
    await addComment(ann, row.id, { body: "Update" });
    await updateRow(ann, row.id, { props: { [person]: [bob.id] } });
    const list = await db.select({ id: notifications.id, kind: notifications.kind }).from(notifications).where(and(eq(notifications.userId, bob.id), eq(notifications.pageId, row.id)));
    // Bob volgt het bord op Alles (hierboven): update, wijziging en toewijzing staan in de inbox.
    expect(list.map((n) => n.kind).sort()).toEqual(["assigned", "change", "comment"]);
    const sent: string[] = [];
    await pushNotifications(list.map((n) => ({ id: n.id, userId: bob.id })), { send: async (_s, payload) => (sent.push(JSON.parse(payload).title), { statusCode: 201 }) });
    expect(sent).toHaveLength(2);
    expect(sent.some((x) => /update/.test(x))).toBe(false);
  });
});
