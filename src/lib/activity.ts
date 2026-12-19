import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { itemActivity, pages, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";
import { canSeeRow } from "./board-model";
import { firstOfType, isFinishedGroup, schemaForLevel, statusGroupOf, type Property, type Props } from "./db-model";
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
    const fields = changes.map(c => c.property);
    // Normaal levert changesOf één wijziging per veld. Bij een herhaling
    // moet de tweede de uitkomst van de eerste kunnen zien.
    if (new Set(fields).size !== fields.length) {
      for (const change of changes) await recordChanges(actor, databaseId, rowId, [change], via);
      return;
    }
    const since = new Date(Date.now() - COALESCE_MS);
    const previous = await db.selectDistinctOn([itemActivity.property], {
      id: itemActivity.id, property: itemActivity.property, actorId: itemActivity.actorId, via: itemActivity.via, before: itemActivity.before,
    }).from(itemActivity)
      .where(and(eq(itemActivity.rowId, rowId), eq(itemActivity.kind, "updated"), inArray(itemActivity.property, fields), gt(itemActivity.at, since)))
      .orderBy(itemActivity.property, desc(itemActivity.at))
      .limit(fields.length);
    const latest = new Map(previous.map(a => [a.property, a]));
    const actions = changes.map((c, i) => {
      const last = latest.get(c.property);
      const merge = last && last.actorId === actor.id && last.via === (via ?? null);
      return {
        ...c, id: merge ? last.id : null, undo: merge && sameValue(last.before as Props[string], c.after),
        ago: changes.length - 1 - i,
      };
    });
    // Bij één veld is rechtstreeks schrijven goedkoper dan een JSON-tabel opbouwen.
    if (actions.length === 1) {
      const { id, undo, property, before, after } = actions[0]!;
      if (!id) await db.insert(itemActivity).values({ databaseId, rowId, actorId: actor.id, kind: "updated", property, before, after, via: via ?? null });
      else if (undo) await db.delete(itemActivity).where(eq(itemActivity.id, id));
      else await db.update(itemActivity).set({ after, at: sql`statement_timestamp()` }).where(eq(itemActivity.id, id));
      return;
    }
    // Voeg samen, draai terug of voeg toe in één opdracht. Bewaar de volgorde
    // van de velden en maak een intussen verdwenen regel niet opnieuw aan.
    // LIMIT geeft de planner de werkelijke omvang van deze kleine set mee.
    await db.execute(sql`
      MERGE INTO ${itemActivity} AS a
      USING (
        SELECT v.*, statement_timestamp() - v.ago * interval '1 microsecond' AS at
        FROM jsonb_to_recordset(${JSON.stringify(actions)}::jsonb)
          AS v(id uuid, property text, before jsonb, after jsonb, undo boolean, ago int)
        LIMIT ${actions.length}
      ) AS change ON a.id = change.id
      WHEN MATCHED AND change.undo THEN DELETE
      WHEN MATCHED THEN UPDATE SET after = change.after, at = change.at
      WHEN NOT MATCHED AND change.id IS NULL THEN
        INSERT (database_id, row_id, actor_id, kind, property, before, after, via, at)
        VALUES (${databaseId}, ${rowId}, ${actor.id}, 'updated', change.property, change.before, change.after, ${via ?? null}, change.at)
    `);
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
  if (!databaseId) throw new AccessError("Geef een item of een bord op.");
  const { databaseScope, visibilityProps } = await import("./databases");
  const { schema, perms, level } = await databaseScope(user, databaseId);
  const checkGroups = perms.hiddenGroups.size > 0;
  const rows = await db
    .select({
      a: {
        id: itemActivity.id, rowId: itemActivity.rowId, actorId: itemActivity.actorId, kind: itemActivity.kind,
        property: itemActivity.property, before: itemActivity.before, after: itemActivity.after, via: itemActivity.via,
        // Dit tijdstip is ook het startpunt voor de volgende pagina. Een Date verliest de microseconden.
        at: sql<string>`to_char(${itemActivity.at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      },
      title: pages.title, props: checkGroups ? visibilityProps(schema) : sql<null>`null`, deletedAt: pages.deletedAt,
    })
    .from(itemActivity)
    .leftJoin(pages, eq(pages.id, itemActivity.rowId))
    .where(
      and(
        by.rowId ? eq(itemActivity.rowId, by.rowId) : eq(itemActivity.databaseId, databaseId),
        opts.before ? lt(itemActivity.at, sql`${opts.before}::timestamptz`) : undefined,
      ),
    )
    .orderBy(desc(itemActivity.at))
    .limit(checkGroups || perms.hiddenColumns.size ? limit * 2 : limit);
  const visible = rows.filter((r) => canSeeRow(schema, perms, (r.props as Props | null) ?? {}) && !(r.a.property && perms.hiddenColumns.has(r.a.property))).slice(0, limit);
  // Een relatie bevat ook UUID's, maar voor die items tonen we alleen het aantal.
  const personFields = new Set(schema.properties.filter(p => p.type === "person").map(p => p.id));
  const authors = visible.flatMap(({ a }) => a.actorId ? [a.actorId] : []);
  const mentioned = peopleIn(visible.flatMap(({ a }) => a.property && personFields.has(a.property) ? [a] : []));
  const people = await names([...new Set([...authors, ...mentioned])]);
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
      at: a.at,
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
  const result = await statusChangesForBoards(user, [databaseId], since);
  const changes = result[databaseId.toLowerCase()];
  if (!changes) throw new AccessError();
  return changes;
}

/** Haal het verloop van een grafiek samen op. Elke bron houdt zijn eigen
 * statuskolom, rechten en limiet. Ontoegankelijke borden ontbreken in het antwoord. */
export async function statusChangesForBoards(user: CurrentUser, ids: string[], since: string) {
  const { databaseScopes, visibilityProps } = await import("./databases");
  const scopes = await databaseScopes(user, ids);
  const changes: Record<string, Record<string, StatusChange[]>> = {};
  const visible = new Map<string, Property>();
  const queries = [...scopes].flatMap(([databaseId, { schema, perms }]) => {
    changes[databaseId] = {};
    const status = firstOfType(schemaForLevel(schema, false), "status");
    if (!status || perms.hiddenColumns.has(status.id)) return [];
    visible.set(databaseId, status);
    return [db
      .select({
        databaseId: itemActivity.databaseId, rowId: itemActivity.rowId, before: itemActivity.before, after: itemActivity.after, at: itemActivity.at,
        props: perms.hiddenGroups.size ? visibilityProps(schema) : sql<null>`null::jsonb`,
      })
      .from(itemActivity)
      .innerJoin(pages, and(eq(pages.id, itemActivity.rowId), eq(pages.parentId, databaseId), isNull(pages.deletedAt)))
      .where(and(eq(itemActivity.databaseId, databaseId), eq(itemActivity.kind, "updated"), eq(itemActivity.property, status.id), gte(itemActivity.at, new Date(since))))
      .orderBy(asc(itemActivity.at))
      .limit(20_000)];
  });
  const [first, second, ...others] = queries;
  if (!first) return changes;
  const rows = second ? await unionAll(first, second, ...others).orderBy(asc(itemActivity.at)) : await first;
  for (const r of rows) {
    const { schema, perms } = scopes.get(r.databaseId)!;
    if (!canSeeRow(schema, perms, (r.props as Props | null) ?? {})) continue;
    const status = visible.get(r.databaseId)!;
    const before = isFinishedGroup(statusGroupOf(status, (r.before ?? null) as Props[string]));
    const after = isFinishedGroup(statusGroupOf(status, (r.after ?? null) as Props[string]));
    if (before === after) continue;
    (changes[r.databaseId]![r.rowId] ??= []).push({ at: r.at.toISOString(), before, after });
  }
  return changes;
}
