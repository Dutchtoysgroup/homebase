import "server-only";
import { and, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pages, sentLog, users } from "@/db/schema";
import type { CurrentUser } from "./access";
import { localParts } from "./automation-model";
import { addDays } from "./db-model";
import { myTasks } from "./databases";
import { notify } from "./notifications";
import { digestMail, digestPeriod, digestTasks, dueForReminder, isEmptyDigest, reminderMail, SEND_HOUR, type DigestContent, type Digest } from "./digest-model";

/**
 * Herinneringen bij deadlines en de overzichtsmail. Draait elk kwartier (src/background-jobs.ts) en doet pas iets
 * vanaf 8 uur 's ochtends. Alles staat per persoon aan of uit in Instellingen; mail staat standaard uit.
 * Elke herinnering en elke mail gaat hooguit één keer (tabel sent_log).
 */

const appUrl = () => (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");

/** Vastleggen dat iets verstuurd is. Geeft false als het al eerder gebeurde. */
async function claim(userId: string, key: string): Promise<boolean> {
  const r = await db.insert(sentLog).values({ userId, key }).onConflictDoNothing().returning({ key: sentLog.key });
  return r.length > 0;
}
const release = (userId: string, key: string) => db.delete(sentLog).where(and(eq(sentLog.userId, userId), eq(sentLog.key, key)));

export interface DigestRun {
  reminders: number;
  mails: number;
  failed: number;
}

export async function runReminders(now = new Date(), opts: { send?: (to: string, mail: { subject: string; text: string; html: string }) => Promise<void> } = {}): Promise<DigestRun> {
  const result: DigestRun = { reminders: 0, mails: 0, failed: 0 };
  const local = localParts(now);
  const hour = Number(local.time.slice(0, 2));
  if (hour < SEND_HOUR) return result;
  const today = local.day;
  const tomorrow = addDays(today, 1);

  let send = opts.send;
  if (!send) {
    const { mailConfig, sendMail } = await import("./mail");
    const { MAIL_LOGO } = await import("./mail-logo");
    const cfg = mailConfig();
    if (cfg) send = (to, mail) => sendMail(cfg, { to, ...mail, inlineImages: [MAIL_LOGO] });
  }

  const people = await db
    .select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active, deadlineReminders: users.deadlineReminders, reminderEmail: users.reminderEmail, digest: users.digest })
    .from(users)
    .where(and(eq(users.active, true), or(eq(users.deadlineReminders, true), eq(users.reminderEmail, true), ne(users.digest, "uit"))));

  for (const p of people) {
    const user: CurrentUser = { id: p.id, name: p.name, email: p.email, isAdmin: p.isAdmin, active: p.active };
    try {
      const tasks = await myTasks(user);
      const due = dueForReminder(tasks, today, tomorrow);

      if (p.deadlineReminders) {
        for (const [when, list] of [["today", due.today], ["tomorrow", due.tomorrow]] as const) {
          for (const t of list) {
            if (!(await claim(p.id, `rem:${t.id}:${when}:${t.day}`))) continue;
            await notify({ userIds: [p.id], actor: user, allowSelf: true, kind: "reminder", pageId: t.id, details: { when, day: t.day, time: t.time } });
            result.reminders++;
          }
        }
      }

      if (p.reminderEmail && send && p.email.includes("@") && due.today.length + due.tomorrow.length > 0) {
        const key = `remmail:${today}`;
        if (await claim(p.id, key)) {
          try {
            await send(p.email, reminderMail({ name: p.name, today, due, appUrl: appUrl() }));
            result.mails++;
          } catch (e) {
            await release(p.id, key);
            throw e;
          }
        }
      }

      const period = digestPeriod(p.digest as Digest, { day: today, weekday: local.weekday, hour });
      if (period && send && p.email.includes("@")) {
        const key = `digest:${period}`;
        if (await claim(p.id, key)) {
          try {
            const weekly = p.digest === "wekelijks";
            const since = new Date(now.getTime() - (weekly ? 7 : 1) * 86_400_000);
            const mentions = await db
              .select({ who: users.name, page: pages.title, pageId: notifications.pageId })
              .from(notifications)
              .leftJoin(users, eq(users.id, notifications.actorId))
              .leftJoin(pages, eq(pages.id, notifications.pageId))
              .where(and(eq(notifications.userId, p.id), inArray(notifications.kind, ["mention", "comment"]), isNull(notifications.readAt), gt(notifications.createdAt, since), isNull(pages.deletedAt)))
              .limit(10);
            const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.userId, p.id), isNull(notifications.readAt)));
            const content: DigestContent = {
              ...digestTasks(tasks, today, weekly ? addDays(today, 6) : tomorrow),
              mentions: mentions.flatMap((m) => (m.pageId ? [{ who: m.who ?? "Iemand", page: m.page || "Naamloos", href: `${appUrl()}/p/${m.pageId}` }] : [])),
              unread: n,
            };
            if (!isEmptyDigest(content)) {
              await send(p.email, digestMail({ name: p.name, today, digest: weekly ? "wekelijks" : "dagelijks", content, appUrl: appUrl() }));
              result.mails++;
            }
          } catch (e) {
            await release(p.id, key);
            throw e;
          }
        }
      }
    } catch (e) {
      result.failed++;
      console.error(`Herinneringen voor ${p.id} mislukt:`, e instanceof Error ? e.message : e);
    }
  }
  // Oude regels opruimen.
  await db.delete(sentLog).where(lt(sentLog.at, sql`now() - interval '60 days'`));
  return result;
}
