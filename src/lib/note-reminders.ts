import "server-only";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, sentLog, users } from "@/db/schema";
import type { CurrentUser } from "./access";
import { localParts } from "./automation-model";
import { addDays, dbSchemaSchema, firstOfType, isFinishedGroup, statusGroupOf, type DateValue, type DbSchema, type Props } from "./db-model";
import { noteDoneProperty, noteDueProperty, noteReminderProperty, reminderAt } from "./notes-model";
import { notify } from "./notifications";

/**
 * Herinneringen die je zelf op een notitie of taak zet (scherm Notities & taken), in je notitiedatabase, je To Do en
 * je Kalender en taken.
 * Elke minuut: wat nu (of in het afgelopen etmaal) aan de beurt is en nog niet is afgevinkt, krijgt één melding (ook
 * in de desktop-app) en, als je herinneringen per mail aan hebt, een mail. Een herinnering die je verzet, gaat opnieuw.
 */

const appUrl = () => (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");
type Send = (to: string, mail: { subject: string; text: string; html: string }) => Promise<void>;

async function claim(userId: string, key: string): Promise<boolean> {
  const r = await db.insert(sentLog).values({ userId, key }).onConflictDoNothing().returning({ key: sentLog.key });
  return r.length > 0;
}

export async function runNoteReminders(now = new Date(), opts: { send?: Send | null } = {}): Promise<{ sent: number; mails: number }> {
  const local = localParts(now);
  const nowKey = `${local.day}T${local.time}`;
  const since = `${addDays(local.day, -1)}T${local.time}`;
  const result = { sent: 0, mails: 0 };

  const people = await db
    .select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active, reminderEmail: users.reminderEmail, notes: users.notesPageId, todo: users.todoPageId, calendar: users.calendarPageId })
    .from(users)
    .where(and(eq(users.active, true), or(isNotNull(users.notesPageId), isNotNull(users.todoPageId), isNotNull(users.calendarPageId))));
  const dbsOf = (p: (typeof people)[number]) => [...new Set([p.notes, p.todo, p.calendar].filter((x): x is string => Boolean(x)))];
  const dbIds = [...new Set(people.flatMap(dbsOf))];
  if (!dbIds.length) return result;
  const schemas = new Map<string, DbSchema>();
  for (const d of await db.select({ id: pages.id, schema: pages.dbSchema }).from(pages).where(and(inArray(pages.id, dbIds), isNull(pages.deletedAt)))) {
    const parsed = dbSchemaSchema.safeParse(d.schema);
    if (parsed.success && noteReminderProperty(parsed.data)) schemas.set(d.id, parsed.data);
  }
  if (!schemas.size) return result;

  let send: Send | null | undefined = opts.send;
  const needMail = people.some((p) => p.reminderEmail);
  if (send === undefined && needMail) {
    const { mailConfig, sendMail } = await import("./mail");
    const { MAIL_LOGO } = await import("./mail-logo");
    const cfg = mailConfig();
    send = cfg ? (to, mail) => sendMail(cfg, { to, ...mail, inlineImages: [MAIL_LOGO] }) : null;
  }

  for (const p of people) {
    const user: CurrentUser = { id: p.id, name: p.name, email: p.email, isAdmin: p.isAdmin, active: p.active };
    for (const dbId of dbsOf(p)) {
      const schema = schemas.get(dbId);
      const rem = schema && noteReminderProperty(schema);
      if (!schema || !rem) continue;
      // To Do en Kalender en taken: klaar via de status, de deadline is het (eerste) andere datumveld.
      const isTodo = dbId !== p.notes;
      const done = noteDoneProperty(schema);
      const status = firstOfType(schema, "status");
      const due = isTodo ? schema.properties.find((x) => x.type === "date" && x.id !== rem.id) : noteDueProperty(schema);
      const rows = await db
        .select({ id: pages.id, title: pages.title, props: pages.props })
        .from(pages)
        .where(and(eq(pages.parentId, dbId), eq(pages.kind, "row"), isNull(pages.deletedAt), sql`${pages.props} ? ${rem.id}`));
      for (const r of rows) {
        const props = (r.props as Props | null) ?? {};
        const at = reminderAt(((props[rem.id] as DateValue | null) ?? null)?.start ?? null);
        if (!at || at > nowKey || at < since) continue;
        const finished = isTodo ? isFinishedGroup(statusGroupOf(status, props[status?.id ?? ""] ?? null)) : Boolean(done && props[done.id] === true);
        if (finished) continue;
        if (!(await claim(p.id, `noterem:${r.id}:${at}`))) continue;
        const dueValue = due ? ((props[due.id] as DateValue | null) ?? null)?.start ?? null : null;
        await notify({ userIds: [p.id], actor: user, allowSelf: true, kind: "reminder", pageId: r.id, details: { when: "set", at, due: dueValue, note: true } });
        result.sent++;
        if (p.reminderEmail && send && p.email.includes("@")) {
          try {
            const { noteReminderMail } = await import("./digest-model");
            await send(p.email, noteReminderMail({ name: p.name, title: r.title, at, due: dueValue, href: `${appUrl()}/notities?notitie=${r.id}`, appUrl: appUrl() }));
            result.mails++;
          } catch (e) {
            console.error("Herinneringsmail mislukt:", e instanceof Error ? e.message : e);
          }
        }
      }
    }
  }
  return result;
}
