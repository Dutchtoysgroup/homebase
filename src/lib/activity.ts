import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { itemActivity, pages, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";
import { canSeeRow } from "./board-model";
import { firstOfType, isComputed, isFinishedGroup, schemaForLevel, statusGroupOf, type Property, type Props } from "./db-model";
import type { StatusChange } from "./chart-model";
import { COALESCE_MS, activitySentence, activityValue, fieldName, sameValue, type ActivityChange, type ActivityKind } from "./activity-model";
import { t } from "./teksten";
import { currentActivityBatch, withActivityBatch } from "./activity-batch";

/**
 * Activiteitenlog (4.6). Vastleggen mag een wijziging nooit laten mislukken: fouten worden gelogd en genegeerd.
 * Lezen gebeurt met de rechten van wie kijkt: verborgen kolommen en groepen blijven verborgen.
 */

export async function recordChanges(actor: Pick<CurrentUser, "id">, databaseId: string, rowId: string, changes: ActivityChange[], via?: string | null) {
  if (!changes.length) return;
  const batchId = currentActivityBatch();
  try {
    const since = new Date(Date.now() - COALESCE_MS);
    for (const c of changes) {
      // Dezelfde persoon, hetzelfde veld, net nog (en in dezelfde bulkactie, of allebei los): die regel bijwerken in
      // plaats van een nieuwe.
      const [last] = await db
        .select()
        .from(itemActivity)
        .where(and(eq(itemActivity.rowId, rowId), eq(itemActivity.kind, "updated"), eq(itemActivity.property, c.property), gt(itemActivity.at, since)))
        .orderBy(desc(itemActivity.at))
        .limit(1);
      if (last && last.actorId === actor.id && (last.via ?? null) === (via ?? null) && (last.batchId ?? null) === batchId) {
        if (sameValue(last.before as Props[string], c.after)) await db.delete(itemActivity).where(eq(itemActivity.id, last.id));
        else await db.update(itemActivity).set({ after: c.after, at: new Date() }).where(eq(itemActivity.id, last.id));
        continue;
      }
      await db.insert(itemActivity).values({ databaseId, rowId, actorId: actor.id, kind: "updated", property: c.property, before: c.before, after: c.after, via: via ?? null, batchId });
    }
  } catch (e) {
    console.error("Activiteit vastleggen mislukt", e);
  }
}

export async function recordEvent(actor: Pick<CurrentUser, "id">, databaseId: string, rowId: string, kind: Exclude<ActivityKind, "updated">, via?: string | null) {
  try {
    await db.insert(itemActivity).values({ databaseId, rowId, actorId: actor.id, kind, via: via ?? null, batchId: currentActivityBatch() });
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
  /**
   * Besluit 13: regels met hetzelfde kenmerk horen bij één bulkactie (bulk aanpassen, archiveren of verwijderen,
   * plakken, een item met subitems). Leeg = een losse wijziging.
   */
  batchId: string | null;
  /** Kun je de hele bulkactie in één keer terugdraaien (revert_activity met batchId)? Per item kijkt de server nog. */
  canRevertBatch: boolean;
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
      batchId: a.batchId ?? null,
      canRevertBatch: Boolean(a.batchId) && editable,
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

/** Waarom een regel van een bulkactie niet terugging. */
export type BatchRevertReason = "gewijzigd" | "geenRecht" | "weg" | "kanNiet" | "alTerug";

/** Eén regel uit het antwoord van revertActivityBatch: een veld of een heel item. */
export interface BatchRevertLine {
  rowId: string;
  rowTitle: string;
  /** De naam van het veld, of leeg bij een heel item (verwijderd, gemaakt of teruggezet). */
  field: string;
  /** Wat de bulkactie deed: updated (een veld), deleted, created of restored (een heel item). */
  kind: ActivityKind;
  /** Alleen als het niet terugging: waarom. */
  reason?: BatchRevertReason;
  /** Bij "gewijzigd": wie het veld daarna wijzigde en wanneer (ISO). */
  changedBy?: string;
  changedAt?: string;
  /** De regel in gewone taal. */
  sentence: string;
}

export interface BatchRevertResult {
  batchId: string;
  /** Het kenmerk van het terugdraaien zelf (dat kan ook weer in één stap terug). Leeg als er niets veranderde. */
  revertBatchId: string | null;
  /** Velden en items die terug zijn. */
  restored: number;
  /** Wat niet terug kon (intussen gewijzigd, geen recht, weg). "alTerug" telt niet mee. */
  skipped: number;
  reverted: BatchRevertLine[];
  notReverted: BatchRevertLine[];
}

const shortWhen = (at: Date) => at.toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });

/**
 * Besluit 13: een hele bulkactie (alles met hetzelfde `batch_id`) in één keer terugdraaien, ook na herladen en via de
 * API. Met dezelfde rechten als zelf aanpassen: wie het bord niet mag bewerken, krijgt een fout; per item en kolom
 * gelden de bordregels (wat niet mag, wordt overgeslagen). De conflictregel is die van de browser
 * (src/lib/undo-model.ts, revertPatch): een veld gaat alleen terug als het nog is wat de bulkactie achterliet.
 * Verwijderde items komen terug via restoreRow, items die de bulkactie maakte of terugzette gaan weer naar de
 * prullenbak. Het terugdraaien is zelf ook een batch (`revertBatchId`).
 */
export async function revertActivityBatch(user: CurrentUser, batchId: string): Promise<BatchRevertResult> {
  const entries = await db.select().from(itemActivity).where(eq(itemActivity.batchId, batchId)).orderBy(asc(itemActivity.at));
  if (!entries.length) throw new AccessError(t("activiteit.batch.bestaatNiet"));
  const { databaseScope, updateRow, deleteRow, restoreRow } = await import("./databases");
  const { unarchiveRow, markArchived } = await import("./archive");
  const scopes = new Map<string, Awaited<ReturnType<typeof databaseScope>>>();
  for (const databaseId of new Set(entries.map((e) => e.databaseId))) {
    const scope = await databaseScope(user, databaseId);
    if (!can.edit(scope.level)) throw new AccessError(t("activiteit.batch.geenRecht"));
    scopes.set(databaseId, scope);
  }

  // Per item: wat de bulkactie als eerste met het item deed (gemaakt, verwijderd, teruggezet) en per veld de waarde
  // van vóór de bulkactie en wat hij achterliet.
  type Field = { property: string; before: Props[string] | null; after: Props[string] | null; at: Date };
  type Plan = { databaseId: string; event: Exclude<ActivityKind, "updated"> | null; fields: Map<string, Field>; last: Date };
  const plans = new Map<string, Plan>();
  for (const e of entries) {
    const plan: Plan = plans.get(e.rowId) ?? { databaseId: e.databaseId, event: null, fields: new Map(), last: e.at };
    plans.set(e.rowId, plan);
    plan.last = e.at;
    if (e.kind !== "updated") {
      plan.event ??= e.kind as Plan["event"];
      continue;
    }
    if (!e.property) continue;
    const f = plan.fields.get(e.property);
    if (f) Object.assign(f, { after: e.after, at: e.at });
    else plan.fields.set(e.property, { property: e.property, before: (e.before ?? null) as Props[string] | null, after: (e.after ?? null) as Props[string] | null, at: e.at });
  }

  const rowIds = [...plans.keys()];
  const rows = new Map(
    (await db.select({ id: pages.id, title: pages.title, props: pages.props, deletedAt: pages.deletedAt }).from(pages).where(inArray(pages.id, rowIds))).map((r) => [r.id, r]),
  );
  const people = await names(peopleIn(entries));

  /** De laatste wijziging aan dit veld ná de bulkactie, buiten de bulkactie: wie zette er iets anders in? */
  const laterChange = async (rowId: string, property: string, since: Date) => {
    const [later] = await db
      .select({ actorId: itemActivity.actorId, at: itemActivity.at })
      .from(itemActivity)
      .where(
        and(
          eq(itemActivity.rowId, rowId),
          eq(itemActivity.kind, "updated"),
          eq(itemActivity.property, property),
          gt(itemActivity.at, since),
          or(isNull(itemActivity.batchId), ne(itemActivity.batchId, batchId)),
        ),
      )
      .orderBy(desc(itemActivity.at))
      .limit(1);
    if (!later) return null;
    const name = later.actorId ? (people[later.actorId] ?? (await names([later.actorId]))[later.actorId]) : undefined;
    return { by: name || t("activiteit.iemand"), at: later.at };
  };

  const reverted: BatchRevertLine[] = [];
  const notReverted: BatchRevertLine[] = [];
  let touched = false;
  const ordered = [...plans].sort((a, b) => b[1].last.getTime() - a[1].last.getTime());

  const revertBatchId = await withActivityBatch(async (newBatch) => {
    for (const [rowId, plan] of ordered) {
      const { schema, perms } = scopes.get(plan.databaseId)!;
      const row = rows.get(rowId);
      const visible = Boolean(row) && canSeeRow(schema, perms, (row!.props as Props | null) ?? {});
      const rowTitle = visible ? row!.title || "Naamloos" : t("activiteit.batch.verborgenItem");
      // Een afgeschermde kolom noemen we niet bij naam.
      const hiddenOr = (property: string) => (property !== "title" && perms.hiddenColumns.has(property) ? t("activiteit.batch.verborgenVeld") : fieldName(schema, property));
      const line = (kind: ActivityKind, field: string, rest: Omit<BatchRevertLine, "rowId" | "rowTitle" | "kind" | "field">): BatchRevertLine => ({ rowId, rowTitle, field, kind, ...rest });
      if (!row || !visible) {
        notReverted.push(
          line(plan.event ?? "updated", "", row ? { reason: "geenRecht", sentence: t("activiteit.batch.redenGeenRecht") } : { reason: "weg", sentence: t("activiteit.batch.redenWeg") }),
        );
        continue;
      }

      let exists = !row.deletedAt;
      if (plan.event) {
        // Vóór de bulkactie bestond het item als hij het verwijderde; niet als hij het maakte of terugzette.
        const shouldExist = plan.event === "deleted";
        if (shouldExist === exists) notReverted.push(line(plan.event, "", { reason: "alTerug", sentence: t("activiteit.batch.alTerug") }));
        else {
          try {
            if (shouldExist) await restoreRow(user, rowId);
            else await deleteRow(user, rowId);
            exists = shouldExist;
            touched = true;
            reverted.push(line(plan.event, "", { sentence: shouldExist ? t("activiteit.batch.itemTerug") : t("activiteit.batch.itemWeg") }));
          } catch (e) {
            if (!(e instanceof AccessError)) throw e;
            notReverted.push(line(plan.event, "", { reason: "geenRecht", sentence: t("activiteit.batch.redenGeenRecht") }));
          }
        }
        // Gemaakt of teruggezet in de bulkactie: weer weg is genoeg, de velden doen er dan niet toe.
        if (plan.event !== "deleted") continue;
      }
      if (!plan.fields.size) continue;
      if (!exists) {
        for (const f of plan.fields.values()) notReverted.push(line("updated", hiddenOr(f.property), { reason: "weg", sentence: t("activiteit.batch.redenWeg") }));
        continue;
      }

      const [now] = await db.select({ title: pages.title, props: pages.props }).from(pages).where(eq(pages.id, rowId));
      const current = (now?.props as Props | null) ?? {};
      const gp = schema.board?.groupProperty;
      const groups = gp ? (schema.properties.find((p) => p.id === gp)?.options ?? []) : [];
      const inArchive = (v: unknown) => typeof v === "string" && groups.some((o) => o.id === v && o.archive);
      const patch: { title?: string; props: Props } = { props: {} };
      const lines: BatchRevertLine[] = [];
      let unarchiveTo: string | null | undefined;
      let rearchiveFrom: string | null | undefined;
      for (const f of plan.fields.values()) {
        const isTitle = f.property === "title";
        const prop = isTitle ? null : schema.properties.find((p) => p.id === f.property);
        if (!isTitle && perms.hiddenColumns.has(f.property)) {
          notReverted.push(line("updated", t("activiteit.batch.verborgenVeld"), { reason: "geenRecht", sentence: t("activiteit.batch.redenGeenRecht") }));
          continue;
        }
        const field = fieldName(schema, f.property);
        if (!isTitle && (!prop || prop.type === "timeTracking" || isComputed(prop.type))) {
          notReverted.push(line("updated", field, { reason: "kanNiet", sentence: t("activiteit.batch.redenKanNiet") }));
          continue;
        }
        if (prop && perms.readOnlyColumns.has(prop.id)) {
          notReverted.push(line("updated", field, { reason: "geenRecht", sentence: t("activiteit.batch.redenGeenRecht") }));
          continue;
        }
        const value = isTitle ? now?.title || null : (current[f.property] ?? null);
        if (!sameValue(value, f.after)) {
          if (sameValue(value, f.before)) {
            notReverted.push(line("updated", field, { reason: "alTerug", sentence: t("activiteit.batch.alTerug") }));
            continue;
          }
          const later = await laterChange(rowId, f.property, f.at);
          notReverted.push(
            line("updated", field, {
              reason: "gewijzigd",
              ...(later ? { changedBy: later.by, changedAt: later.at.toISOString() } : {}),
              sentence: later ? t("activiteit.batch.gewijzigdDoor", { wie: later.by, wanneer: shortWhen(later.at) }) : t("activiteit.batch.gewijzigd"),
            }),
          );
          continue;
        }
        if (isTitle) patch.title = typeof f.before === "string" ? f.before : "";
        else if (f.property === gp && inArchive(f.after) && !inArchive(f.before)) unarchiveTo = typeof f.before === "string" ? f.before : null;
        else {
          patch.props[f.property] = f.before;
          if (f.property === gp && inArchive(f.before) && !inArchive(f.after)) rearchiveFrom = typeof f.after === "string" ? f.after : null;
        }
        lines.push(line("updated", field, { sentence: t("activiteit.batch.veldTerug", { veld: field, van: activityValue(schema, f.property, f.before, people) || t("activiteit.batch.leeg") }) }));
      }
      if (!lines.length) continue;
      try {
        // Uit het archief via de gewone route: dan verdwijnen ook wanneer, door wie en uit welke groep.
        if (unarchiveTo !== undefined) await unarchiveRow(user, rowId, unarchiveTo);
        if (patch.title !== undefined || Object.keys(patch.props).length) {
          await updateRow(user, rowId, { ...(patch.title !== undefined ? { title: patch.title } : {}), props: patch.props }, { via: "terugzetten" });
        }
        if (rearchiveFrom !== undefined) await markArchived(rowId, user.id, rearchiveFrom);
        touched = true;
        reverted.push(...lines);
      } catch (e) {
        if (!(e instanceof AccessError)) throw e;
        notReverted.push(...lines.map((l) => ({ ...l, reason: "geenRecht" as const, sentence: t("activiteit.batch.redenGeenRecht") })));
      }
    }
    return newBatch;
  });

  return {
    batchId,
    revertBatchId: touched ? revertBatchId : null,
    restored: reverted.length,
    skipped: notReverted.filter((l) => l.reason !== "alTerug").length,
    reverted,
    notReverted,
  };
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
  const { databaseScopes } = await import("./databases");
  const scopes = await databaseScopes(user, ids);
  const changes: Record<string, Record<string, StatusChange[]>> = {};
  const visible = new Map<string, Property>();
  const queries = [...scopes].flatMap(([databaseId, { schema, perms }]) => {
    changes[databaseId] = {};
    const status = firstOfType(schemaForLevel(schema, false), "status");
    if (!status || perms.hiddenColumns.has(status.id)) return [];
    visible.set(databaseId, status);
    return [db
      .select({ databaseId: itemActivity.databaseId, rowId: itemActivity.rowId, before: itemActivity.before, after: itemActivity.after, at: itemActivity.at, props: pages.props })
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
