import "server-only";
import { cache } from "react";
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pages, spaces, users } from "@/db/schema";
import { batchPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";

/**
 * Meldingen voor het belletje bovenin. Een melding maken mag de actie zelf nooit laten mislukken: fouten worden
 * gelogd en verder genegeerd. Je krijgt nooit een melding van je eigen actie.
 */
export type NotificationKind = "mention" | "share" | "space" | "assigned" | "automation" | "comment" | "reminder" | "change" | "boardOwner" | "staleBoard";

const MUTABLE = new Set<NotificationKind>(["mention", "comment", "change", "assigned", "automation"]);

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
    // Een bord op "Niets" (4.5): geen meldingen over dat bord, behalve een persoonlijke @-vermelding. Herinneringen
    // (die je zelf zette) en meldingen over eigenaarschap komen wel.
    if (input.pageId && MUTABLE.has(input.kind) && !(input.kind === "mention" && !input.details?.team)) {
      const muted = await (await import("./follows")).mutedOn(input.pageId, targets);
      targets = targets.filter((id) => !muted.has(id));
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
    // Inbox naar nul (T2, besluit 8): stond er iets over dit item op later met "of eerder als er iets gebeurt", dan
    // komt dat nu terug, met wie er iets deed. Los van de flag, zodat uitzetten altijd veilig is.
    if (input.pageId) await laterTerugBijActiviteit(targets, input.pageId, input.actor.id, input.kind);
    // Ook als pushmelding op telefoon en computer (R23). Niet wachten: de actie zelf hoeft daar niet op te wachten.
    void import("./push").then((m) => m.pushNotifications(made)).catch((e) => console.error("Pushmelding mislukt", e));
  } catch (e) {
    console.error("Melding maken mislukt", e);
  }
}

/**
 * "Of eerder als er iets gebeurt" (Inbox naar nul, T2): meldingen van deze mensen over deze pagina die op later staan
 * met ofEerder, komen terug als ongelezen, met `terugOm: "activiteit"`, wie het was en wat voor melding. mailedAt
 * blijft staan: daar komt geen mail meer over (de nieuwe melding zelf volgt de gewone regels).
 */
async function laterTerugBijActiviteit(userIds: string[], pageId: string, actorId: string, kind: NotificationKind) {
  if (!userIds.length) return;
  await db
    .update(notifications)
    .set({
      readAt: null,
      details: sql`(coalesce(${notifications.details}, '{}'::jsonb) - 'later' - 'terugOm' - 'terugOp' - 'terugTot' - 'terugWie' - 'terugSoort') || jsonb_strip_nulls(jsonb_build_object('terugOm', 'activiteit', 'terugOp', ${new Date().toISOString()}::text, 'terugWie', (select ${users.name} from ${users} where ${users.id} = ${actorId}), 'terugSoort', ${kind}::text))`,
    })
    .where(
      and(
        inArray(notifications.userId, userIds),
        eq(notifications.pageId, pageId),
        isNotNull(notifications.readAt),
        sql`${notifications.details} -> 'later' ->> 'ofEerder' = 'true'`,
      ),
    );
}

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  createdAt: string;
  read: boolean;
  /** Bewaard in de inbox (4.5). */
  saved: boolean;
  actorName: string | null;
  pageId: string | null;
  pageTitle: string | null;
  /** Is de pagina een item (rij), dan de database ervan: de melding opent dan het itempaneel op het bord. */
  itemOf: string | null;
  spaceId: string | null;
  spaceName: string | null;
  details: Record<string, unknown> | null;
  /** Gaat de melding over een update waar je meteen op kunt antwoorden? */
  canReply: boolean;
}

/** De tabbladen van de inbox (4.5). */
export const INBOX_TABS = ["all", "mentions", "assigned", "saved"] as const;
export type InboxTab = (typeof INBOX_TABS)[number];

export interface InboxQuery {
  ids?: string[];
  tab?: InboxTab;
  unreadOnly?: boolean;
  /** Voor verder bladeren: alleen meldingen van voor dit tijdstip. */
  before?: string;
}

export async function listNotifications(user: CurrentUser, limit = 30, opts: InboxQuery = {}): Promise<NotificationItem[]> {
  if (opts.ids && !opts.ids.length) return [];
  const where = [eq(notifications.userId, user.id)];
  if (opts.ids) where.push(inArray(notifications.id, opts.ids));
  if (opts.tab === "mentions") where.push(eq(notifications.kind, "mention"));
  if (opts.tab === "assigned") where.push(inArray(notifications.kind, ["assigned", "boardOwner"]));
  if (opts.tab === "saved") where.push(isNotNull(notifications.savedAt));
  if (opts.unreadOnly) where.push(isNull(notifications.readAt));
  if (opts.before) where.push(lt(notifications.createdAt, new Date(opts.before)));
  const rows = await db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
      savedAt: notifications.savedAt,
      actorName: users.name,
      pageId: notifications.pageId,
      pageTitle: pages.title,
      pageKind: pages.kind,
      pageParent: pages.parentId,
      pageDeleted: pages.deletedAt,
      spaceId: notifications.spaceId,
      spaceName: spaces.name,
      details: notifications.details,
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorId))
    .leftJoin(pages, eq(pages.id, notifications.pageId))
    .leftJoin(spaces, eq(spaces.id, notifications.spaceId))
    .where(and(...where))
    .orderBy(desc(notifications.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  // Een pagina waar je intussen niet meer bij kunt (of die weg is), noemen we niet bij naam.
  // Bij een item ook de database erboven: een los gedeeld item (zoals een notitie uit iemands privélijst) opent dan als
  // eigen pagina, niet in het paneel van een bord of lijst waar je niet bij kunt.
  // In één SQL-ronde voor alle unieke pagina-id's (in plaats van N×getPageAccess bij elke 45s-poll).
  const ids = rows.flatMap((r) => [...(r.pageId ? [r.pageId] : []), ...(r.pageKind === "row" && r.pageParent ? [r.pageParent] : [])]);
  const levels = await batchPageAccess(user, ids);
  return rows.map((r) => {
    const level = r.pageId ? levels.get(r.pageId) ?? null : null;
    const canSee = level !== null && !r.pageDeleted;
    const details = (r.details as Record<string, unknown> | null) ?? null;
    return {
      id: r.id,
      kind: r.kind as NotificationKind,
      createdAt: r.createdAt.toISOString(),
      read: Boolean(r.readAt),
      saved: Boolean(r.savedAt),
      actorName: r.actorName,
      pageId: canSee ? r.pageId : null,
      pageTitle: r.pageId ? (canSee ? r.pageTitle || "Naamloos" : null) : null,
      itemOf: canSee && r.pageKind === "row" && r.pageParent && levels.get(r.pageParent) ? r.pageParent : null,
      spaceId: r.spaceId,
      spaceName: r.spaceName,
      details,
      canReply: canSee && can.comment(level!) && (r.kind === "mention" || r.kind === "comment") && typeof details?.commentId === "string",
    };
  });
}

/** Bewaren in de inbox, of weer weghalen uit Bewaard. */
export async function setSaved(user: CurrentUser, id: string, saved: boolean) {
  const [row] = await db
    .update(notifications)
    .set({ savedAt: saved ? new Date() : null })
    .where(and(eq(notifications.id, id), eq(notifications.userId, user.id)))
    .returning({ id: notifications.id });
  if (!row) throw new Error("Deze melding bestaat niet (meer).");
}

/** Weer ongelezen maken, om later op terug te komen. */
export async function markUnread(user: CurrentUser, ids: string[]) {
  if (!ids.length) return;
  await db.update(notifications).set({ readAt: null }).where(and(eq(notifications.userId, user.id), inArray(notifications.id, ids)));
}

/** Ongelezen per tabblad, voor de tellers in de inbox. */
export async function unreadPerTab(user: CurrentUser): Promise<Record<InboxTab, number>> {
  const [row] = await db
    .select({
      all: sql<number>`count(*) filter (where ${notifications.readAt} is null)::int`,
      mentions: sql<number>`count(*) filter (where ${notifications.readAt} is null and ${notifications.kind} = 'mention')::int`,
      assigned: sql<number>`count(*) filter (where ${notifications.readAt} is null and ${notifications.kind} in ('assigned', 'boardOwner'))::int`,
      saved: sql<number>`count(*) filter (where ${notifications.savedAt} is not null)::int`,
    })
    .from(notifications)
    .where(eq(notifications.userId, user.id));
  return { all: row?.all ?? 0, mentions: row?.mentions ?? 0, assigned: row?.assigned ?? 0, saved: row?.saved ?? 0 };
}

/** De regel in de Inbox (naar nul) waar een melding bij hoort: één per item, anders de melding zelf. */
export const inboxRegelSleutel = sql<string>`coalesce(${notifications.pageId}::text, 'n:' || ${notifications.id}::text)`;

/**
 * De ene ongelezen-teller (F7; IB-8, besluit 35): het getal op de bel, bij Inbox in de zijbalk, op Mijn werk, op het
 * icoon van de desktop-app en in de samenvatting per mail. Met Inbox naar nul (Labs) telt het items, net als Te doen
 * in de Inbox (één regel per item); anders meldingen. In de browser houdt src/lib/unread-client.ts het getal bij.
 */
export async function unreadCount(user: Pick<CurrentUser, "id">): Promise<number> {
  const { labVoor } = await import("./labs");
  const perItem = await labVoor(user, "inbox-naar-nul").catch(() => false);
  const [row] = await db
    .select({ n: perItem ? sql<number>`count(distinct ${inboxRegelSleutel})::int` : sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

export const unreadCountCached = cache(unreadCount);

/** Gelezen markeren: deze id's, of (zonder id's) alles. */
export async function markRead(user: CurrentUser, ids?: string[]) {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt), ids ? inArray(notifications.id, ids) : undefined));
}

/**
 * Gelezen volgt wat je doet (besluit 1; IB-3, IB-4). Alleen jouw eigen meldingen, en alleen over die ene pagina of dat
 * ene item: een subitem is een eigen pagina en houdt zijn meldingen. De mail en de samenvatting slaan gelezen meldingen
 * over (notification-mail.ts, digest.ts), dus hierna komt er ook geen mail meer over.
 *
 * - "updates": je zag de updates (itempaneel, updates onder een pagina) of schreef er zelf een. Dan zijn de meldingen
 *   over updates gelezen: een nieuwe update of antwoord ("comment") en een @-vermelding in een update.
 * - "opened": je opende het item of de pagina. Dan zijn de meldingen "toegewezen" en "gedeeld met jou" gelezen.
 * - Al het andere (wijzigingen, herinneringen, automatiseringen, vermeldingen in de tekst) blijft tot je het zelf leest.
 *
 * Alleen de app roept dit aan. Via de API en de MCP verandert "gelezen" alleen met mark_notifications_read en
 * update_notification: een agent die leest of schrijft, wil niet zeggen dat jij het zag.
 * Geeft terug hoeveel meldingen nu gelezen zijn, zodat het scherm de bel meteen kan bijwerken.
 */
export async function markReadOnPage(user: Pick<CurrentUser, "id">, pageId: string, what: "updates" | "opened"): Promise<number> {
  const kinds =
    what === "updates"
      ? sql`(${notifications.kind} = 'comment' OR (${notifications.kind} = 'mention' AND (${notifications.details} ->> 'comment') = 'true'))`
      : inArray(notifications.kind, ["assigned", "share"]);
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt), eq(notifications.pageId, pageId), kinds))
    .returning({ id: notifications.id });
  return rows.length;
}

/** "Bijgelezen" in de terugblik: jouw meldingen over precies de updates die daarin stonden. */
export async function markReadForComments(user: Pick<CurrentUser, "id">, commentIds: string[]): Promise<number> {
  if (!commentIds.length) return 0;
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, user.id),
        isNull(notifications.readAt),
        inArray(notifications.kind, ["comment", "mention"]),
        inArray(sql<string>`${notifications.details} ->> 'commentId'`, commentIds),
      ),
    )
    .returning({ id: notifications.id });
  return rows.length;
}
