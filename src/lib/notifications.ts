import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pages, spaces, users } from "@/db/schema";
import { getPageAccess, type CurrentUser } from "./access";

/**
 * Meldingen voor het belletje bovenin. Een melding maken mag de actie zelf nooit laten mislukken: fouten worden
 * gelogd en verder genegeerd. Je krijgt nooit een melding van je eigen actie.
 */
export type NotificationKind = "mention" | "share" | "space" | "assigned" | "automation" | "comment" | "reminder" | "change";

export async function notify(input: {
  userIds: Iterable<string>;
  actor: Pick<CurrentUser, "id">;
  kind: NotificationKind;
  pageId?: string | null;
  spaceId?: string | null;
  details?: Record<string, unknown>;
  /** Ook aan de actor zelf (een automatisering die jou iets laat weten). */
  allowSelf?: boolean;
}) {
  try {
    const ids = [...new Set(input.userIds)].filter((id) => id && (input.allowSelf || id !== input.actor.id));
    if (!ids.length) return;
    let targets = ids;
    // Dezelfde vermelding op dezelfde pagina binnen tien minuten telt maar één keer (iemand die typt en herstelt).
    if (input.kind === "mention" && input.pageId) {
      const recent = await db
        .select({ userId: notifications.userId })
        .from(notifications)
        .where(
          and(
            inArray(notifications.userId, ids),
            eq(notifications.kind, "mention"),
            eq(notifications.pageId, input.pageId),
            eq(notifications.actorId, input.actor.id),
            sql`${notifications.createdAt} > now() - interval '10 minutes'`,
          ),
        );
      const skip = new Set(recent.map((r) => r.userId));
      targets = ids.filter((id) => !skip.has(id));
    }
    if (!targets.length) return;
    const made = await db
      .insert(notifications)
      .values(
        targets.map((userId) => ({
          userId,
          actorId: input.actor.id,
          kind: input.kind,
          pageId: input.pageId ?? null,
          spaceId: input.spaceId ?? null,
          details: input.details ?? null,
        })),
      )
      .returning({ id: notifications.id, userId: notifications.userId });
    // Ook als pushmelding op telefoon en computer (R23). Niet wachten: de actie zelf hoeft daar niet op te wachten.
    void import("./push").then((m) => m.pushNotifications(made)).catch((e) => console.error("Pushmelding mislukt", e));
  } catch (e) {
    console.error("Melding maken mislukt", e);
  }
}

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  createdAt: string;
  read: boolean;
  actorName: string | null;
  pageId: string | null;
  pageTitle: string | null;
  spaceId: string | null;
  spaceName: string | null;
  details: Record<string, unknown> | null;
}

export async function listNotifications(user: CurrentUser, limit = 30, opts: { ids?: string[] } = {}): Promise<NotificationItem[]> {
  if (opts.ids && !opts.ids.length) return [];
  const rows = await db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
      actorName: users.name,
      pageId: notifications.pageId,
      pageTitle: pages.title,
      pageDeleted: pages.deletedAt,
      spaceId: notifications.spaceId,
      spaceName: spaces.name,
      details: notifications.details,
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorId))
    .leftJoin(pages, eq(pages.id, notifications.pageId))
    .leftJoin(spaces, eq(spaces.id, notifications.spaceId))
    .where(opts.ids ? and(eq(notifications.userId, user.id), inArray(notifications.id, opts.ids)) : eq(notifications.userId, user.id))
    .orderBy(desc(notifications.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  // Een pagina waar je intussen niet meer bij kunt (of die weg is), noemen we niet bij naam.
  const visible = new Map<string, boolean>();
  await Promise.all(
    [...new Set(rows.flatMap((r) => (r.pageId ? [r.pageId] : [])))].map(async (id) => {
      visible.set(id, await getPageAccess(user, id).then(() => true, () => false));
    }),
  );
  return rows.map((r) => {
    const canSee = r.pageId ? visible.get(r.pageId) === true && !r.pageDeleted : false;
    return {
      id: r.id,
      kind: r.kind as NotificationKind,
      createdAt: r.createdAt.toISOString(),
      read: Boolean(r.readAt),
      actorName: r.actorName,
      pageId: canSee ? r.pageId : null,
      pageTitle: r.pageId ? (canSee ? r.pageTitle || "Naamloos" : null) : null,
      spaceId: r.spaceId,
      spaceName: r.spaceName,
      details: (r.details as Record<string, unknown> | null) ?? null,
    };
  });
}

export async function unreadCount(user: CurrentUser): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

/** Gelezen markeren: deze id's, of (zonder id's) alles. */
export async function markRead(user: CurrentUser, ids?: string[]) {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt), ids ? inArray(notifications.id, ids) : undefined));
}
