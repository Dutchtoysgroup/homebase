import "server-only";
import { and, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { mailMutes, notifications, pages, sentLog, spaces, users } from "@/db/schema";
import { batchPageAccess, type CurrentUser } from "./access";
import { localParts } from "./automation-model";
import { addDays } from "./db-model";
import { myTasks } from "./databases";
import { notify } from "./notifications";
import { resolvePersonalDatabases } from "./personal";
import { DEFAULT_TEAM_MAIL, digestMail, digestPeriod, digestTasks, dueForReminder, isEmptyDigest, mailDue, parseDeadlineMail, reminderMail, SEND_HOUR, type DigestContent, type Digest, type TeamMailRule } from "./digest-model";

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

  // Lees de verzendstatus van vandaag vóór het laden van taken. claim() blijft beslissend,
  // ook als twee processen dezelfde momentopname lezen.
  const moment = { day: today, weekday: local.weekday, hour };
  const reminderKey = `remmail:${today}`;
  const daily = digestPeriod("dagelijks", moment);
  const weekly = digestPeriod("wekelijks", moment);
  const digestSent = alias(sentLog, "digest_sent");
  const people = await db
    .select({
      id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active,
      notesPageId: users.notesPageId, todoPageId: users.todoPageId, calendarPageId: users.calendarPageId, showAssigned: users.showAssigned,
      deadlineReminders: users.deadlineReminders, reminderEmail: users.reminderEmail, deadlineMail: users.deadlineMail,
      digest: users.digest, reminderSent: sentLog.key, digestSent: digestSent.key,
      // PostgreSQL berekent deze bovengrens één keer, ook voor teams met een oudere instelling.
      maxDays: sql<number | null>`(SELECT max(${spaces.deadlineMailDays}) FROM ${spaces})`,
      teamMail: sql<boolean>`EXISTS (SELECT 1 FROM ${spaces} WHERE ${spaces.kind} = 'team' AND ${spaces.deadlineMail})`,
    })
    .from(users)
    .leftJoin(sentLog, and(eq(sentLog.userId, users.id), eq(sentLog.key, reminderKey)))
    .leftJoin(digestSent, and(eq(digestSent.userId, users.id), sql`${digestSent.key} = CASE ${users.digest}
      WHEN 'dagelijks' THEN ${daily && `digest:${daily}`}
      WHEN 'wekelijks' THEN ${weekly && `digest:${weekly}`}
    END`))
    .where(and(eq(users.active, true), or(eq(users.deadlineReminders, true), eq(users.reminderEmail, true), ne(users.deadlineMail, "uit"), ne(users.digest, "uit"))));

  // Per database de afspraak van het team (R53); borden buiten een team volgen de standaard. Eén keer per ronde.
  const rules = new Map<string, TeamMailRule>();
  const loadRules = async (ids: string[]) => {
    const missing = ids.filter((id) => !rules.has(id));
    if (!missing.length) return;
    const rows = await db
      .select({ id: pages.id, kind: spaces.kind, on: spaces.deadlineMail, days: spaces.deadlineMailDays })
      .from(pages)
      .innerJoin(spaces, eq(spaces.id, pages.spaceId))
      .where(inArray(pages.id, missing));
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of missing) {
      const r = byId.get(id);
      rules.set(id, r && r.kind === "team" ? { on: r.on, days: r.days } : DEFAULT_TEAM_MAIL);
    }
  };

  for (const p of people) {
    const user: CurrentUser = { id: p.id, name: p.name, email: p.email, isAdmin: p.isAdmin, active: p.active };
    try {
      const canMail = send && p.email.includes("@");
      const deadlineMail = parseDeadlineMail(p.deadlineMail);
      const itemMail = deadlineMail === "aan" || (deadlineMail === "team" && (DEFAULT_TEAM_MAIL.on || p.teamMail));
      const wantMail = canMail && (p.reminderEmail || itemMail) && !p.reminderSent;
      const period = canMail && !p.digestSent && digestPeriod(p.digest as Digest, moment);
      if (!p.deadlineReminders && !wantMail && !period) continue;
      const days = wantMail && itemMail ? Math.max(1, DEFAULT_TEAM_MAIL.days, p.maxDays ?? 0) : 1;
      const tasks = await myTasks(user, {
        personal: await resolvePersonalDatabases(p),
        reminderWindow: period ? undefined : { from: today, until: addDays(today, days + 1) },
      });
      if (p.deadlineReminders) {
        const due = dueForReminder(tasks, today, tomorrow);
        for (const [when, list] of [["today", due.today], ["tomorrow", due.tomorrow]] as const) {
          for (const t of list) {
            if (!(await claim(p.id, `rem:${t.id}:${when}:${t.day}`))) continue;
            await notify({ userIds: [p.id], actor: user, allowSelf: true, kind: "reminder", pageId: t.id, details: { when, day: t.day, time: t.time } });
            result.reminders++;
          }
        }
      }

      if (send && wantMail && tasks.length) {
        const items = tasks.filter((t) => t.kind === "item");
        await loadRules([...new Set(items.map((t) => t.databaseId))]);
        const muted = new Set((await db.select({ id: mailMutes.databaseId }).from(mailMutes).where(eq(mailMutes.userId, p.id))).map((m) => m.id));
        const mail = mailDue(tasks, { today, reminderEmail: p.reminderEmail, deadlineMail, ruleOf: (id) => rules.get(id) ?? DEFAULT_TEAM_MAIL, muted });
        const all = [...mail.today, ...mail.tomorrow, ...mail.soon];
        if (all.length && (await claim(p.id, reminderKey))) {
          try {
            const boards = [...new Map(all.filter((t) => t.kind === "item").map((t) => [t.databaseId, { id: t.databaseId, title: t.databaseTitle }])).values()];
            await send(p.email, reminderMail({ name: p.name, today, due: mail, boards, appUrl: appUrl() }));
            result.mails++;
          } catch (e) {
            await release(p.id, reminderKey);
            throw e;
          }
        }
      }

      if (send && period) {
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
  if (send) await standInMails({ today, send, result, loadRules, rules });
  return result;
}

/**
 * Afwezig (R39): wie afwezig is en een vervanger heeft, laat de deadlinemail over zijn of haar items ook naar de
 * vervanger gaan. Alleen items (to-do's zijn van jou alleen) en alleen items die de vervanger zelf mag zien. Volgt de
 * mailinstelling van de afwezige; staat die op "uit", dan geldt de afspraak van het team.
 */
async function standInMails(ctx: {
  today: string;
  send: (to: string, mail: { subject: string; text: string; html: string }) => Promise<void>;
  result: DigestRun;
  loadRules: (ids: string[]) => Promise<void>;
  rules: Map<string, TeamMailRule>;
}) {
  const { today, send, result } = ctx;
  const away = await db
    .select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, awayUntil: users.awayUntil, deadlineMail: users.deadlineMail, standInId: users.standInId })
    .from(users)
    .where(and(
      eq(users.active, true),
      sql`${users.awayUntil} >= ${today}::date`,
      sql`${users.standInId} IS NOT NULL`,
      sql`NOT EXISTS (
        SELECT 1 FROM ${sentLog}
        WHERE ${sentLog.userId} = ${users.standInId} AND ${sentLog.key} = 'vervang:' || ${users.id}::text || ':' || ${today}
      )`,
    ));
  for (const a of away) {
    try {
      const [s] = await db
        .select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active })
        .from(users)
        .where(and(eq(users.id, a.standInId!), eq(users.active, true)));
      if (!s || !s.email.includes("@") || s.id === a.id) continue;
      const absent: CurrentUser = { id: a.id, name: a.name, email: a.email, isAdmin: a.isAdmin, active: true };
      const standIn: CurrentUser = s;
      const items = (await myTasks(absent)).filter((t) => t.kind === "item");
      if (!items.length) continue;
      await ctx.loadRules([...new Set(items.map((t) => t.databaseId))]);
      const muted = new Set((await db.select({ id: mailMutes.databaseId }).from(mailMutes).where(eq(mailMutes.userId, s.id))).map((m) => m.id));
      const setting = parseDeadlineMail(a.deadlineMail);
      const due = mailDue(items, { today, reminderEmail: false, deadlineMail: setting === "uit" ? "team" : setting, ruleOf: (id) => ctx.rules.get(id) ?? DEFAULT_TEAM_MAIL, muted });
      // Alleen wat de vervanger zelf mag zien: een afgeschermd bord blijft afgeschermd.
      const allowed = await batchPageAccess(standIn, [...due.today, ...due.tomorrow, ...due.soon].map((t) => t.id));
      const visible = (t: (typeof items)[number]) => allowed.has(t.id);
      const mail = { today: due.today.filter(visible), tomorrow: due.tomorrow.filter(visible), soon: due.soon.filter(visible) };
      const all = [...mail.today, ...mail.tomorrow, ...mail.soon];
      const key = `vervang:${a.id}:${today}`;
      if (!all.length || !(await claim(s.id, key))) continue;
      try {
        const boards = [...new Map(all.map((t) => [t.databaseId, { id: t.databaseId, title: t.databaseTitle }])).values()];
        await send(s.email, reminderMail({ name: s.name, today, due: mail, boards, appUrl: appUrl(), forPerson: { name: a.name, until: a.awayUntil! } }));
        result.mails++;
      } catch (e) {
        await release(s.id, key);
        throw e;
      }
    } catch (e) {
      result.failed++;
      console.error(`Mail voor de vervanger van ${a.id} mislukt:`, e instanceof Error ? e.message : e);
    }
  }
}
