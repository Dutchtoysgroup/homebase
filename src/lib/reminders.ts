import "server-only";
import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, reminders, sentLog, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { localParts } from "./automation-model";
import { isRowOpen } from "./db-compute";
import { dbSchemaSchema } from "./db-validation";
import { addDays, oneDeadline, type DateValue, type Props } from "./db-model";
import { noteDueProperty, REMINDER_DEFAULT_TIME, reminderAt, statusDueProperty } from "./notes-model";
import { notify } from "./notifications";

/**
 * Persoonlijke herinneringen (R8): één motor voor alles wat je kunt afvinken. Je eigen to-do's en notities, en items
 * van borden en gedeelde databases. Een herinnering is van jou; je collega's zien hem niet en krijgen hem niet.
 *
 * Herhalen is een eigenschap van de taak zelf (iedereen ziet hem doorschuiven). Schuift de deadline door, dan schuiven
 * de herinneringen van iedereen op die taak evenveel dagen mee (shiftReminders).
 *
 * Elke minuut (src/background-jobs.ts): wat nu (of in het afgelopen etmaal) aan de beurt is en nog open staat, geeft
 * één melding (ook in de desktop-app) en, als je herinneringen per mail aan hebt, een mail.
 */

const AT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
const appUrl = () => (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");

/** Een tijdstip als "2026-12-04T09:00" of "2026-12-04" (dan om 09:00). Anders een duidelijke fout. */
export function cleanReminderAt(value: string): string {
  const v = value.trim().slice(0, 16);
  if (!AT.test(v)) throw new AccessError("Geef de herinnering als datum (2026-12-04) of datum en tijd (2026-12-04T09:00).");
  return v;
}

/** Je herinnering op een taak of item zetten (of weghalen met null). Je moet de taak kunnen zien. */
export async function setReminder(user: CurrentUser, pageId: string, at: string | null) {
  const access = await getPageAccess(user, pageId);
  if (access.page.kind !== "row") throw new AccessError("Een herinnering zet je op een taak, notitie of item.");
  if (at === null) {
    await db.delete(reminders).where(and(eq(reminders.userId, user.id), eq(reminders.pageId, pageId)));
    return { ok: true, at: null };
  }
  const clean = cleanReminderAt(at);
  await db
    .insert(reminders)
    .values({ userId: user.id, pageId, at: clean })
    .onConflictDoUpdate({ target: [reminders.userId, reminders.pageId], set: { at: clean, createdAt: new Date() } });
  return { ok: true, at: clean };
}

/** Jouw herinneringen op deze rijen (id → tijdstip). Zonder rijen: al je herinneringen. */
export async function remindersFor(userId: string, pageIds?: string[]): Promise<Record<string, string>> {
  if (pageIds && !pageIds.length) return {};
  const found = await db
    .select({ pageId: reminders.pageId, at: reminders.at })
    .from(reminders)
    .where(pageIds ? and(eq(reminders.userId, userId), inArray(reminders.pageId, pageIds)) : eq(reminders.userId, userId));
  return Object.fromEntries(found.map((r) => [r.pageId, r.at]));
}

/** Je herinnering op één rij, of null. */
export async function reminderOf(userId: string, pageId: string): Promise<string | null> {
  return (await remindersFor(userId, [pageId]))[pageId] ?? null;
}

/** Een herhalende taak schuift door. Schuif alle nog ongewijzigde herinneringen mee en behoud hun lokale tijd. */
export async function shiftReminders(pageId: string, days: number): Promise<void> {
  if (!days) return;
  const found = await db.select({ userId: reminders.userId, at: reminders.at }).from(reminders).where(eq(reminders.pageId, pageId));
  if (!found.length) return;
  const shifts = found.map(({ userId, at }) => ({ id: userId, was: at, next: addDays(at.slice(0, 10), days) + at.slice(10) }));
  await db.execute(sql`
    update ${reminders} as r set at = s.next
    from jsonb_to_recordset(${JSON.stringify(shifts)}::jsonb) as s(id uuid, was text, next text)
    where r.page_id = ${pageId} and r.user_id = s.id and r.at = s.was
  `);
}

type Send = (to: string, mail: { subject: string; text: string; html: string }) => Promise<void>;

async function claim(userId: string, key: string): Promise<boolean> {
  const r = await db.insert(sentLog).values({ userId, key }).onConflictDoNothing().returning({ key: sentLog.key });
  return r.length > 0;
}

/** De motor: elke minuut. Geeft het aantal meldingen en mails terug. */
export async function runReminders(now = new Date(), opts: { send?: Send | null } = {}): Promise<{ sent: number; mails: number }> {
  const local = localParts(now);
  const nowKey = `${local.day}T${local.time}`;
  const since = `${addDays(local.day, -1)}T${local.time}`;
  const result = { sent: 0, mails: 0 };

  // Elke minuut kijken we een etmaal terug. Sla al afgehandelde combinaties van persoon, taak en tijd over
  // vóór het ophalen van de taakinhoud en de rechtencontrole. De unieke claim blijft nodig bij gelijktijdige runs.
  const scheduledAt = sql`case when length(${reminders.at}) = 10
    then ${reminders.at} || ${`T${REMINDER_DEFAULT_TIME}`}
    else left(${reminders.at}, 16) end`;
  const list = await db
    .select({
      userId: reminders.userId,
      pageId: reminders.pageId,
      at: reminders.at,
      title: pages.title,
      props: pages.props,
      parentId: pages.parentId,
      name: users.name,
      email: users.email,
      isAdmin: users.isAdmin,
      active: users.active,
      reminderEmail: users.reminderEmail,
      notes: users.notesPageId,
      todo: users.todoPageId,
      calendar: users.calendarPageId,
    })
    .from(reminders)
    .innerJoin(pages, eq(pages.id, reminders.pageId))
    .innerJoin(users, eq(users.id, reminders.userId))
    .where(and(
      gte(reminders.at, since.slice(0, 10)),
      lte(reminders.at, `${nowKey}~`),
      isNull(pages.deletedAt),
      eq(users.active, true),
      sql`${scheduledAt} between ${since} and ${nowKey}`,
      sql`not exists (
        select 1 from ${sentLog}
        where ${sentLog.userId} = ${reminders.userId}
          and ${sentLog.key} = 'noterem:' || ${reminders.pageId}::text || ':' || ${scheduledAt}
      )`,
    ));
  if (!list.length) return result;
  // Gearchiveerd (1.64): geen herinnering meer, net als bij klaar.
  const archived = await (await import("./archive-sql")).archivedRowIds(list.map((r) => r.pageId));

  const parentIds = [...new Set(list.map((r) => r.parentId).filter((x): x is string => Boolean(x)))];
  const schemas = new Map(
    (await db.select({ id: pages.id, schema: pages.dbSchema }).from(pages).where(inArray(pages.id, parentIds))).flatMap((d) => {
      const parsed = dbSchemaSchema.safeParse(d.schema);
      return parsed.success ? [[d.id, parsed.data] as const] : [];
    }),
  );

  let send: Send | null | undefined = opts.send;
  if (send === undefined && list.some((r) => r.reminderEmail)) {
    const { mailConfig, sendMail } = await import("./mail");
    const { MAIL_LOGO } = await import("./mail-logo");
    const cfg = mailConfig();
    send = cfg ? (to, mail) => sendMail(cfg, { to, ...mail, inlineImages: [MAIL_LOGO] }) : null;
  }

  for (const r of list) {
    const at = reminderAt(r.at)!;
    const schema = r.parentId ? schemas.get(r.parentId) : undefined;
    const props = (r.props as Props | null) ?? {};
    // Al klaar of gestopt: geen herinnering meer.
    if (schema && !isRowOpen(schema, props)) continue;
    if (archived.has(r.pageId)) continue;
    const user: CurrentUser = { id: r.userId, name: r.name, email: r.email, isAdmin: r.isAdmin, active: r.active };
    // Kun je er niet meer bij (rechten afgenomen), dan ook geen melding.
    try {
      await getPageAccess(user, r.pageId);
    } catch {
      continue;
    }
    // Dezelfde sleutel als vóór R8, zodat een overgezette herinnering niet nog eens komt.
    if (!(await claim(r.userId, `noterem:${r.pageId}:${at}`))) continue;
    const own = [r.notes, r.todo, r.calendar].includes(r.parentId);
    const dueProp = schema ? (r.parentId === r.notes ? noteDueProperty(schema) : statusDueProperty(schema)) : null;
    const rawDue = dueProp ? ((props[dueProp.id] as DateValue | null) ?? null) : null;
    const dueValue = dueProp && rawDue ? oneDeadline(dueProp, rawDue).start : null;
    await notify({ userIds: [r.userId], actor: user, allowSelf: true, kind: "reminder", pageId: r.pageId, details: { when: "set", at, due: dueValue, note: own, ...(own || !r.parentId ? {} : { database: r.parentId }) } });
    result.sent++;
    if (r.reminderEmail && send && r.email.includes("@")) {
      try {
        const { noteReminderMail } = await import("./digest-model");
        const href = own ? `${appUrl()}/notities?notitie=${r.pageId}` : `${appUrl()}/p/${r.parentId}?item=${r.pageId}`;
        await send(r.email, noteReminderMail({ name: r.name, title: r.title, at, due: dueValue, href, appUrl: appUrl() }));
        result.mails++;
      } catch (e) {
        console.error("Herinneringsmail mislukt:", e instanceof Error ? e.message : e);
      }
    }
  }
  return result;
}

export { REMINDER_DEFAULT_TIME };
