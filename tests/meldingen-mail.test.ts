import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { ensurePrivateSpace, createPage, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { getNotificationMail, runNotificationMails, setNotificationMail } from "@/lib/notification-mail";
import { parseNotificationMail } from "@/lib/notification-mail-model";
import { runTool } from "@/lib/api/tools";

/** R12: meldingen per mail, gebundeld. */

const stamp = Date.now();
const mk = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `mm-${name}-${stamp}@test.local`, name: `${name} ${stamp}` });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, pageA: string, pageB: string;
type Sent = { to: string; subject: string; text: string; html: string };

/** Een melding van Bob voor Ann, zoveel minuten geleden. */
async function melding(kind: "mention" | "comment" | "change", pageId: string, minAgo: number) {
  const [n] = await db
    .insert(notifications)
    .values({ userId: ann.id, actorId: bob.id, kind, pageId, details: kind === "comment" ? { excerpt: "Kun je hiernaar kijken?" } : {}, createdAt: new Date(Date.now() - minAgo * 60_000) })
    .returning({ id: notifications.id });
  return n.id;
}

beforeAll(async () => {
  [ann, bob] = await Promise.all([mk("Ann"), mk("Bob")]);
  const space = (await ensurePrivateSpace(bob)).id;
  pageA = (await createPage(bob, { spaceId: space, title: `Campagne ${stamp}` })).id;
  pageB = (await createPage(bob, { spaceId: space, title: `Banner ${stamp}` })).id;
  for (const p of [pageA, pageB]) await sharePage(bob, p, ann.id, "edit");
  // Delen gaf al meldingen; die laten we buiten de test.
  await db.update(notifications).set({ mailedAt: new Date() }).where(eq(notifications.userId, ann.id));
});

describe("meldingen per mail", () => {
  it("standaard: alles uit, alleen aan wat je zelf aanzet", () => {
    expect(parseNotificationMail(null)).toEqual({ mention: false, comment: false, assigned: false, share: false, space: false, automation: false, change: false });
    expect(parseNotificationMail({ mention: true, onzin: true })).toMatchObject({ mention: true, comment: false });
  });

  it("zonder eigen keuze komt er geen mail, en de melding blijft ongelezen in de inbox", async () => {
    const send = vi.fn(async () => {});
    const id = await melding("mention", pageA, 12);
    await runNotificationMails(new Date(), { send });
    expect(send.mock.calls.filter((c) => (c as unknown[])[0] === ann.email)).toHaveLength(0);
    const [row] = await db.select().from(notifications).where(eq(notifications.id, id));
    expect(row.readAt).toBeNull();
    expect(row.mailedAt).not.toBeNull(); // behandeld: later aanzetten geeft geen oude mails
  });

  it("pas na 10 minuten ongelezen, gebundeld per pagina, en hoogstens één mail per kwartier", async () => {
    await setNotificationMail(ann, { mention: true, comment: true });
    const sent: Sent[] = [];
    const send = async (to: string, m: Omit<Sent, "to">) => void sent.push({ to, ...m });
    const nieuw = await melding("mention", pageA, 2); // te vers
    const a1 = await melding("mention", pageA, 12);
    const a2 = await melding("comment", pageA, 11);
    const b1 = await melding("comment", pageB, 15);
    const gelezen = await melding("mention", pageB, 20);
    await db.update(notifications).set({ readAt: new Date() }).where(eq(notifications.id, gelezen));
    const uit = await melding("change", pageB, 30); // standaard uit

    await runNotificationMails(new Date(), { send });
    const mine = sent.filter((m) => m.to === ann.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toBe("3 nieuwe meldingen");
    expect(mine[0].text).toContain(`Campagne ${stamp}`);
    expect(mine[0].text).toContain(`Banner ${stamp}`);
    expect(mine[0].text).toContain("Kun je hiernaar kijken?");
    expect(mine[0].text).toContain("/mail/uit/mention");
    expect(mine[0].text).toContain("/mail/uit/comment");
    expect(mine[0].text).not.toContain("/mail/uit/change");

    const rows = await db.select({ id: notifications.id, mailedAt: notifications.mailedAt }).from(notifications).where(inArray(notifications.id, [nieuw, a1, a2, b1, gelezen, uit]));
    const mailed = (id: string) => Boolean(rows.find((r) => r.id === id)?.mailedAt);
    expect([a1, a2, b1].every(mailed)).toBe(true);
    expect(mailed(nieuw)).toBe(false);
    expect(mailed(gelezen)).toBe(false);
    expect(mailed(uit)).toBe(true); // uitgezet: behandeld, nooit per mail

    // Binnen het kwartier: de verse melding wacht, ook als hij oud genoeg wordt.
    await db.update(notifications).set({ createdAt: new Date(Date.now() - 11 * 60_000) }).where(eq(notifications.id, nieuw));
    sent.length = 0;
    await runNotificationMails(new Date(), { send });
    expect(sent.filter((m) => m.to === ann.email)).toHaveLength(0);
    // Een kwartier later wel, als losse mail met de zin van de melding als onderwerp.
    await runNotificationMails(new Date(Date.now() + 16 * 60_000), { send });
    const later = sent.filter((m) => m.to === ann.email);
    expect(later).toHaveLength(1);
    expect(later[0].subject).toContain("noemde je");
  });

  it("een soort uitzetten, ook via de API", async () => {
    expect((await setNotificationMail(ann, { mention: false })).mention).toBe(false);
    expect((await getNotificationMail(ann)).comment).toBe(true);
    const r = (await runTool(ann, "update_settings", { notificationMail: { mention: true, change: true } })) as { notificationMail: Record<string, boolean> };
    expect(r.notificationMail).toMatchObject({ mention: true, change: true });
    expect(((await runTool(ann, "get_settings", {})) as { notificationMail: Record<string, boolean> }).notificationMail.change).toBe(true);
  });
});
