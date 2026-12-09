import "server-only";
import { and, eq, gt, inArray, isNull, like, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications, sentLog, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { listNotifications } from "./notifications";
import { MAIL_GAP_MS, MAIL_KINDS, PUSH_KINDS, SEEN_WINDOW_MS, isMailKind, notificationMail, parseNotificationMail, parseNotificationPush, type MailKind, type NotificationMail, type NotificationPush, type PushKind } from "./notification-mail-model";

/**
 * Meldingen per mail, gebundeld (R12). Draait elke minuut (src/background-jobs.ts).
 *
 * - Een melding gaat pas per mail als je hem na 10 minuten nog niet in de app zag (gelezen).
 * - Hoogstens één mail per persoon per kwartier; wat erbij komt, wacht op de volgende.
 * - In de mail staan de meldingen gegroepeerd per item of pagina, met onderaan per soort een afmeldlink.
 * - Meldingen ouder dan een dag gaan niet meer per mail (na een storing geen stapel oude mails).
 * - Herinneringen hebben hun eigen mails (src/lib/digest.ts, src/lib/reminders.ts) en tellen hier niet mee.
 */

const appUrl = () => (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");

type Send = (to: string, mail: { subject: string; text: string; html: string }) => Promise<void>;

export async function runNotificationMails(now = new Date(), opts: { send?: Send } = {}): Promise<{ mails: number; notifications: number; failed: number }> {
  const result = { mails: 0, notifications: 0, failed: 0 };
  let send = opts.send;
  if (!send) {
    const { mailConfig, sendMail } = await import("./mail");
    const { MAIL_LOGO } = await import("./mail-logo");
    const cfg = mailConfig();
    if (!cfg) return result;
    send = (to, mail) => sendMail(cfg, { to, ...mail, inlineImages: [MAIL_LOGO] });
  }

  const seenBefore = new Date(now.getTime() - SEEN_WINDOW_MS);
  const dayAgo = new Date(now.getTime() - 24 * 3600_000);
  // Te oud voor een mail: alleen ongelezen meldingen markeren zodat de partiële index notifications_mail_idx gebruikt
  // wordt en al gelezen meldingen niet onnodig opnieuw worden weggeschreven.
  await db
    .update(notifications)
    .set({ mailedAt: now })
    .where(and(isNull(notifications.mailedAt), isNull(notifications.readAt), lte(notifications.createdAt, dayAgo)));

  const due = await db
    .select({ id: notifications.id, userId: notifications.userId, kind: notifications.kind, pageId: notifications.pageId })
    .from(notifications)
    .where(and(isNull(notifications.mailedAt), isNull(notifications.readAt), lte(notifications.createdAt, seenBefore), gt(notifications.createdAt, dayAgo)));
  if (!due.length) return result;

  const byUser = new Map<string, typeof due>();
  for (const n of due) byUser.set(n.userId, [...(byUser.get(n.userId) ?? []), n]);
  const people = await db
    .select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active, notificationMail: users.notificationMail })
    .from(users)
    .where(inArray(users.id, [...byUser.keys()]));

  for (const p of people) {
    const list = byUser.get(p.id) ?? [];
    const markHandled = (ids: string[]) =>
      ids.length ? db.update(notifications).set({ mailedAt: now }).where(inArray(notifications.id, ids)) : Promise.resolve();
    try {
      const settings = parseNotificationMail(p.notificationMail);
      const wanted = list.filter((n) => isMailKind(n.kind) && settings[n.kind]);
      // Uitgezette soorten en herinneringen: nooit per mail. Inactieve accounts of zonder mailadres: ook niet.
      const skip = p.active && p.email.includes("@") ? list.filter((n) => !wanted.includes(n)) : list;
      await markHandled(skip.map((n) => n.id));
      if (!p.active || !p.email.includes("@") || !wanted.length) continue;

      // Hoogstens één mail per kwartier.
      const [recent] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(sentLog)
        .where(and(eq(sentLog.userId, p.id), like(sentLog.key, "notifmail:%"), gt(sentLog.at, new Date(now.getTime() - MAIL_GAP_MS))));
      if ((recent?.n ?? 0) > 0) continue;

      const user: CurrentUser = { id: p.id, name: p.name, email: p.email, isAdmin: p.isAdmin, active: p.active };
      // Pagina's waar je niet (meer) bij kunt, staan er niet in.
      const hadPage = new Set(wanted.filter((n) => n.pageId).map((n) => n.id));
      const items = (await listNotifications(user, 100, { ids: wanted.map((n) => n.id) })).filter((n) => (hadPage.has(n.id) ? Boolean(n.pageId) : Boolean(n.spaceId)));
      const shown = new Set(items.map((i) => i.id));
      await markHandled(wanted.filter((n) => !shown.has(n.id)).map((n) => n.id));
      if (!items.length) continue;
      items.reverse(); // oudste eerst

      const key = `notifmail:${now.toISOString()}`;
      const claimed = await db.insert(sentLog).values({ userId: p.id, key }).onConflictDoNothing().returning({ key: sentLog.key });
      if (!claimed.length) continue;
      try {
        await send(p.email, notificationMail({ name: p.name, items, appUrl: appUrl() }));
      } catch (e) {
        await db.delete(sentLog).where(and(eq(sentLog.userId, p.id), eq(sentLog.key, key)));
        throw e;
      }
      await markHandled(items.map((i) => i.id));
      result.mails++;
      result.notifications += items.length;
    } catch (e) {
      result.failed++;
      console.error(`Meldingenmail voor ${p.id} mislukt:`, e instanceof Error ? e.message : e);
    }
  }
  return result;
}

export async function getNotificationMail(user: CurrentUser): Promise<NotificationMail> {
  const [row] = await db.select({ v: users.notificationMail }).from(users).where(eq(users.id, user.id));
  if (!row) throw new AccessError("Dit account bestaat niet.");
  return parseNotificationMail(row.v);
}

export async function getNotificationPush(user: CurrentUser): Promise<NotificationPush> {
  const [row] = await db.select({ v: users.notificationPush }).from(users).where(eq(users.id, user.id));
  if (!row) throw new AccessError("Dit account bestaat niet.");
  return parseNotificationPush(row.v);
}

export async function setNotificationPush(user: CurrentUser, patch: Partial<Record<PushKind, boolean>>): Promise<NotificationPush> {
  if (!user.active) throw new AccessError();
  const next = { ...(await getNotificationPush(user)) };
  for (const k of PUSH_KINDS) if (typeof patch[k] === "boolean") next[k] = patch[k]!;
  await db.update(users).set({ notificationPush: next }).where(eq(users.id, user.id));
  return next;
}

/** Eén of meer soorten aan of uit zetten. */
export async function setNotificationMail(user: CurrentUser, patch: Partial<Record<MailKind, boolean>>): Promise<NotificationMail> {
  if (!user.active) throw new AccessError();
  const next = { ...(await getNotificationMail(user)) };
  for (const k of MAIL_KINDS) if (typeof patch[k] === "boolean") next[k] = patch[k]!;
  await db.update(users).set({ notificationMail: next }).where(eq(users.id, user.id));
  return next;
}
