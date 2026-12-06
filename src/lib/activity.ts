import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { itemActivity, pages, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";
import { canSeeRow } from "./board-model";
import { firstOfType, isFinishedGroup, schemaForLevel, statusGroupOf, type Props } from "./db-model";
import type { StatusChange } from "./chart-model";
import { COALESCE_MS, activitySentence, activityValue, fieldName, sameValue, type ActivityChange, type ActivityKind } from "./activity-model";
import { t } from "./teksten";

/**
 * Activiteitenlog (4.6). Vastleggen mag een wijziging nooit laten mislukken: fouten worden gelogd en genegeerd.
 * Lezen gebeurt met de rechten van wie kijkt: verborgen kolommen en groepen blijven verborgen.
 */

export async function recordChanges(actor: Pick<CurrentUser, "id">, databaseId: string, rowId: string, changes: ActivityChange[], via?: string | null) {
  if (!changes.length) return;
  try {
    const since = new Date(Date.now() - COALESCE_MS);
    for (const c of changes) {
      // Dezelfde persoon, hetzelfde veld, net nog: die regel bijwerken in plaats van een nieuwe.
      const [last] = await db
        .select()
        .from(itemActivity)
        .where(and(eq(itemActivity.rowId, rowId), eq(itemActivity.kind, "updated"), eq(itemActivity.property, c.property), gt(itemActivity.at, since)))
        .orderBy(desc(itemActivity.at))
        .limit(1);
      if (last && last.actorId === actor.id && (last.via ?? null) === (via ?? null)) {
        if (sameValue(last.before as Props[string], c.after)) await db.delete(itemActivity).where(eq(itemActivity.id, last.id));
        else await db.update(itemActivity).set({ after: c.after, at: new Date() }).where(eq(itemActivity.id, last.id));
        continue;
      }
      await db.insert(itemActivity).values({ databaseId, rowId, actorId: actor.id, kind: "updated", property: c.property, before: c.before, after: c.after, via: via ?? null });
    }
  } catch (e) {
    console.error("Activiteit vastleggen mislukt", e);
  }
}

export async function recordEvent(actor: Pick<CurrentUser, "id">, databaseId: string, rowId: string, kind: Exclude<ActivityKind, "updated">, via?: string | null) {
  try {
    await db.insert(itemActivity).values({ databaseId, rowId, actorId: actor.id, kind, via: via ?? null });
  } catch (e) {
    console.error("Activiteit vastleggen mislukt", e);
  }
}

export interface ActivityEntry {
  id: string;
  rowId: string;
  rowTitle: string;
  kind: ActivityKind;
  actorName: string;
  at: string;
  field: string;
  from: string;
  to: string;
  via: string | null;
  sentence: string;
  /** Kun je deze wijziging terugzetten (een gewijzigd veld dat je mag aanpassen)? */
  canRevert: boolean;
}

async function names(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids));
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

/**
 * Het log van één item (`rowId`) of van een hele database (`databaseId`), nieuwste eerst. `before` = een tijdstip
 * (ISO) om verder terug te bladeren.
 */
export async function listActivity(user: CurrentUser, by: { rowId?: string; databaseId?: string }, opts: { limit?: number; before?: string } = {}): Promise<ActivityEntry[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  let databaseId = by.databaseId;
  if (by.rowId) {
    const access = await getPageAccess(user, by.rowId);
    if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Dit is geen item.");
    databaseId = access.page.parentId;
  }
  if (!databaseId) throw new AccessError("Geef een item of een database op.");
  const { databaseScope } = await import("./databases");
  const { schema, perms, level } = await databaseScope(user, databaseId);
  const rows = await db
    .select({ a: itemActivity, title: pages.title, props: pages.props, deletedAt: pages.deletedAt })
    .from(itemActivity)
    .leftJoin(pages, eq(pages.id, itemActivity.rowId))
    .where(
      and(
        by.rowId ? eq(itemActivity.rowId, by.rowId) : eq(itemActivity.databaseId, databaseId),
        opts.before ? lt(itemActivity.at, new Date(opts.before)) : undefined,
      ),
    )
    .orderBy(desc(itemActivity.at))
    .limit(limit * 2);
  const visible = rows.filter((r) => canSeeRow(schema, perms, (r.props as Props | null) ?? {}) && !(r.a.property && perms.hiddenColumns.has(r.a.property))).slice(0, limit);
  const people = await names([...new Set([...visible.flatMap((r) => (r.a.actorId ? [r.a.actorId] : [])), ...peopleIn(visible.map((r) => r.a))])]);
  const editable = can.edit(level);
  return visible.map(({ a, title, deletedAt }) => {
    const kind = a.kind as ActivityKind;
    const field = fieldName(schema, a.property);
    const from = activityValue(schema, a.property ?? "", a.before as Props[string], people);
    const to = activityValue(schema, a.property ?? "", a.after as Props[string], people);
    const actorName = (a.actorId && people[a.actorId]) || t("activiteit.iemand");
    const prop = a.property && a.property !== "title" ? schema.properties.find((p) => p.id === a.property) : null;
    const canRevert =
      kind === "updated" && editable && !deletedAt && (a.property === "title" || (!!prop && !perms.readOnlyColumns.has(prop.id) && prop.type !== "timeTracking"));
    return {
      id: a.id,
      rowId: a.rowId,
      rowTitle: title || "Naamloos",
      kind,
      actorName,
      at: a.at.toISOString(),
      field,
      from,
      to,
      via: a.via,
      sentence: activitySentence({ kind, actorName, field, from, to, via: a.via }),
      canRevert,
    };
  });
}

/** Personen die in een personenkolom genoemd worden, om hun naam te kunnen tonen. */
function peopleIn(list: { before: unknown; after: unknown }[]): string[] {
  const out: string[] = [];
  const uuid = /^[0-9a-f-]{36}$/i;
  for (const a of list) for (const v of [a.before, a.after]) if (Array.isArray(v)) for (const x of v) if (typeof x === "string" && uuid.test(x)) out.push(x);
  return out;
}

/** Een gewijzigd veld terugzetten naar de waarde van vóór die wijziging. Met dezelfde rechten als zelf aanpassen. */
export async function revertActivity(user: CurrentUser, activityId: string) {
  const [a] = await db.select().from(itemActivity).where(eq(itemActivity.id, activityId));
  if (!a) throw new AccessError("Deze wijziging bestaat niet (meer).");
  if (a.kind !== "updated" || !a.property) throw new AccessError(t("activiteit.kanNiet"));
  const [row] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.id, a.rowId), isNull(pages.deletedAt)));
  if (!row) throw new AccessError("Dit item staat in de prullenbak. Zet het eerst terug.");
  const { updateRow } = await import("./databases");
  const before = (a.before ?? null) as Props[string] | null;
  if (a.property === "title") await updateRow(user, a.rowId, { title: typeof before === "string" ? before : "" }, { via: "terugzetten" });
  else await updateRow(user, a.rowId, { props: { [a.property]: before } }, { via: "terugzetten" });
  return { rowId: a.rowId };
}

/**
 * De statuswijzigingen van de items van een bord sinds `since`, oud naar nieuw, als "klaar of niet" (voor het verloop
 * per week in een grafiek, plan 4.8 punt 2). Met de rechten van wie kijkt: een verborgen statuskolom geeft niets,
 * items die je niet mag zien staan er niet in.
 */
export async function statusChanges(user: CurrentUser, databaseId: string, since: string): Promise<Record<string, StatusChange[]>> {
  const { databaseScope } = await import("./databases");
  const { schema, perms } = await databaseScope(user, databaseId);
  const status = firstOfType(schemaForLevel(schema, false), "status");
  if (!status || perms.hiddenColumns.has(status.id)) return {};
  const rows = await db
    .select({ rowId: itemActivity.rowId, before: itemActivity.before, after: itemActivity.after, at: itemActivity.at, props: pages.props })
    .from(itemActivity)
    .innerJoin(pages, and(eq(pages.id, itemActivity.rowId), isNull(pages.deletedAt)))
    .where(and(eq(itemActivity.databaseId, databaseId), eq(itemActivity.kind, "updated"), eq(itemActivity.property, status.id), gte(itemActivity.at, new Date(since))))
    .orderBy(asc(itemActivity.at))
    .limit(20_000);
  const done = (v: unknown) => isFinishedGroup(statusGroupOf(status, (v ?? null) as Props[string]));
  const out: Record<string, StatusChange[]> = {};
  for (const r of rows) {
    if (!canSeeRow(schema, perms, (r.props as Props | null) ?? {})) continue;
    const before = done(r.before);
    const after = done(r.after);
    if (before === after) continue;
    (out[r.rowId] ??= []).push({ at: r.at.toISOString(), before, after });
  }
  return out;
}
