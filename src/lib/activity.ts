import "server-only";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { itemActivity, pages, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { can } from "./permissions";
import { canSeeRow } from "./board-model";
import { firstOfType, isComputed, isFinishedGroup, schemaForLevel, statusGroupOf, type Property, type PropValue, type Props } from "./db-model";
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
      batchId: itemActivity.batchId,
    }).from(itemActivity)
      .where(and(eq(itemActivity.rowId, rowId), eq(itemActivity.kind, "updated"), inArray(itemActivity.property, fields), gt(itemActivity.at, since)))
      .orderBy(itemActivity.property, desc(itemActivity.at))
      .limit(fields.length);
    const latest = new Map(previous.map(a => [a.property, a]));
    const actions = changes.map((c, i) => {
      const last = latest.get(c.property);
      // Alleen samenvoegen binnen dezelfde bulkactie, of als ze allebei los zijn (besluit 13).
      const merge = last && last.actorId === actor.id && last.via === (via ?? null) && (last.batchId ?? null) === batchId;
      return {
        ...c, id: merge ? last.id : null, undo: merge && sameValue(last.before as Props[string], c.after),
        ago: changes.length - 1 - i,
      };
    });
    // Bij één veld is rechtstreeks schrijven goedkoper dan een JSON-tabel opbouwen.
    if (actions.length === 1) {
      const { id, undo, property, before, after } = actions[0]!;
      if (!id) await db.insert(itemActivity).values({ databaseId, rowId, actorId: actor.id, kind: "updated", property, before, after, via: via ?? null, batchId });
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
        INSERT (database_id, row_id, actor_id, kind, property, before, after, via, batch_id, at)
        VALUES (${databaseId}, ${rowId}, ${actor.id}, 'updated', change.property, change.before, change.after, ${via ?? null}, ${batchId}::uuid, change.at)
    `);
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
  /** Hoeveel wijzigingen de hele bulkactie heeft, ook wat niet op deze pagina staat. */
  batchSize?: number;
  /** Deed jij dit zelf? */
  mine: boolean;
  /** Wie het deed, om wijzigingen van dezelfde persoon kort na elkaar samen te tonen. Leeg: onbekend. */
  actorId: string | null;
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
  const target = by.rowId ? { rowId: by.rowId } : by.databaseId;
  if (!target) throw new AccessError("Geef een item of een bord op.");
  const { databaseScope, visibilityProps } = await import("./databases");
  const { schema, perms, level } = await databaseScope(user, target);
  const checkGroups = perms.hiddenGroups.size > 0;
  const rows = await db
    .select({
      a: {
        id: itemActivity.id, rowId: itemActivity.rowId, actorId: itemActivity.actorId, kind: itemActivity.kind,
        property: itemActivity.property, before: itemActivity.before, after: itemActivity.after, via: itemActivity.via, batchId: itemActivity.batchId,
        // Dit tijdstip is ook het startpunt voor de volgende pagina. Een Date verliest de microseconden.
        at: sql<string>`to_char(${itemActivity.at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      },
      title: pages.title, props: checkGroups ? visibilityProps(schema) : sql<null>`null`, deletedAt: pages.deletedAt,
    })
    .from(itemActivity)
    .leftJoin(pages, eq(pages.id, itemActivity.rowId))
    .where(
      and(
        typeof target === "string" ? eq(itemActivity.databaseId, target) : eq(itemActivity.rowId, target.rowId),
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
  // Hoe groot elke bulkactie is, ook als hij niet op één pagina past. Met afgeschermde kolommen of groepen niet: dan
  // zou het aantal verraden wat je niet mag zien.
  const batchIds = [...new Set(visible.flatMap(({ a }) => (a.batchId ? [a.batchId] : [])))];
  const sizes = new Map(
    batchIds.length && !checkGroups && !perms.hiddenColumns.size
      ? (await db.select({ id: itemActivity.batchId, n: count() }).from(itemActivity).where(inArray(itemActivity.batchId, batchIds)).groupBy(itemActivity.batchId)).map((r) => [r.id, r.n])
      : [],
  );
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
      batchId: a.batchId ?? null,
      canRevertBatch: Boolean(a.batchId) && editable,
      ...(a.batchId && sizes.has(a.batchId) ? { batchSize: sizes.get(a.batchId) } : {}),
      mine: a.actorId === user.id,
      actorId: a.actorId,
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

/** Wat er bij één losse wijziging gebeurde (revertActivity). */
export interface RevertResult {
  rowId: string;
  /** Terug? Zo niet, dan staat in `reason` waarom: intussen weer gewijzigd, of het stond al terug. */
  reverted: boolean;
  reason?: BatchRevertReason;
  changedBy?: string;
  changedAt?: string;
  sentence: string;
  /** Het kenmerk van het terugzetten zelf, om dat weer terug te draaien. Leeg als er niets veranderde. */
  revertBatchId: string | null;
}

/**
 * Een gewijzigd veld terugzetten naar de waarde van vóór die wijziging. Met dezelfde rechten als zelf aanpassen, en
 * met dezelfde conflictregel als een bulkactie: wat een collega intussen weer wijzigde, blijft staan.
 */
export async function revertActivity(user: CurrentUser, activityId: string): Promise<RevertResult> {
  const [a] = await db.select().from(itemActivity).where(eq(itemActivity.id, activityId));
  if (!a) throw new AccessError("Deze wijziging bestaat niet (meer).");
  if (a.kind !== "updated" || !a.property) throw new AccessError(t("activiteit.kanNiet"));
  const [row] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.id, a.rowId), isNull(pages.deletedAt)));
  if (!row) throw new AccessError("Dit item staat in de prullenbak. Zet het eerst terug.");
  const r = await revertEntries(user, [a], { geenRecht: t("activiteit.geenRecht") });
  const line = r.reverted[0] ?? r.notReverted[0]!;
  if (line.reason === "geenRecht" || line.reason === "kanNiet" || line.reason === "weg") throw new AccessError(line.sentence);
  return {
    rowId: a.rowId,
    reverted: r.restored > 0,
    ...(line.reason ? { reason: line.reason } : {}),
    ...(line.changedBy ? { changedBy: line.changedBy, changedAt: line.changedAt } : {}),
    sentence: line.sentence,
    revertBatchId: r.revertBatchId,
  };
}

/** Zoveel losse wijzigingen draai je hoogstens in één keer terug. */
export const MAX_REVERT = 200;

/**
 * Een paar losse wijzigingen samen terugzetten (kort na elkaar gedaan, in de Geschiedenis van een bord als één groep).
 * Per veld geldt de conflictregel; zat er een wijziging van iemand anders tussen, dan gaat het veld niet verder terug
 * dan wat die ander achterliet.
 */
export async function revertActivities(user: CurrentUser, ids: string[]): Promise<Omit<BatchRevertResult, "batchId">> {
  const unique = [...new Set(ids)].slice(0, MAX_REVERT);
  const entries = unique.length ? await db.select().from(itemActivity).where(inArray(itemActivity.id, unique)).orderBy(asc(itemActivity.at)) : [];
  if (!entries.length) throw new AccessError("Deze wijziging bestaat niet (meer).");
  if (entries.some((e) => e.kind !== "updated" || !e.property)) throw new AccessError(t("activiteit.kanNiet"));
  return revertEntries(user, entries, { geenRecht: t("activiteit.geenRecht"), chain: true });
}

/**
 * Wie wijzigde dit veld nadat jij er `left` in zette (voor de melding na Ctrl+Z: "Kim wijzigde dit om 14:10")? Null als
 * dat niet bekend is, of als je het veld niet mag zien.
 */
export async function laterChange(user: CurrentUser, rowId: string, property: string, left: PropValue | null): Promise<{ by: string; at: string; mine: boolean } | null> {
  const { databaseScope } = await import("./databases");
  const { schema, perms } = await databaseScope(user, { rowId });
  if (property !== "title" && perms.hiddenColumns.has(property)) return null;
  const [row] = await db.select({ props: pages.props }).from(pages).where(eq(pages.id, rowId));
  if (!row || !canSeeRow(schema, perms, (row.props as Props | null) ?? {})) return null;
  const [last] = await db
    .select({ actorId: itemActivity.actorId, at: itemActivity.at, after: itemActivity.after })
    .from(itemActivity)
    .where(and(eq(itemActivity.rowId, rowId), eq(itemActivity.kind, "updated"), eq(itemActivity.property, property)))
    .orderBy(desc(itemActivity.at))
    .limit(1);
  // De laatste regel is nog wat jij achterliet: dan weten we niet wie er daarna iets anders in zette.
  if (!last || sameValue(last.after as Props[string], left)) return null;
  const name = last.actorId ? (await names([last.actorId]))[last.actorId] : undefined;
  return { by: name || t("activiteit.iemand"), at: last.at.toISOString(), mine: last.actorId === user.id };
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
  return { batchId, ...(await revertEntries(user, entries, { geenRecht: t("activiteit.batch.geenRecht") })) };
}

/**
 * Regels uit het log samen terugdraaien (oudste eerst), met de rechten van `user` en de conflictregel. `chain`: losse
 * wijzigingen, waar iets van een ander tussen kan zitten.
 */
async function revertEntries(
  user: CurrentUser,
  entries: (typeof itemActivity.$inferSelect)[],
  opts: { geenRecht: string; chain?: boolean },
): Promise<Omit<BatchRevertResult, "batchId">> {
  const ids = entries.map((e) => e.id);
  const { databaseScope, updateRow, deleteRow, restoreRow } = await import("./databases");
  const { unarchiveRow, markArchived } = await import("./archive");
  const scopes = new Map<string, Awaited<ReturnType<typeof databaseScope>>>();
  for (const databaseId of new Set(entries.map((e) => e.databaseId))) {
    const scope = await databaseScope(user, databaseId);
    if (!can.edit(scope.level)) throw new AccessError(opts.geenRecht);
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
    // Zat er iets van een ander tussen, dan gaat het veld terug naar wat die ander achterliet, niet verder.
    if (f && opts.chain && !sameValue(f.after, (e.before ?? null) as Props[string] | null)) f.before = (e.before ?? null) as Props[string] | null;
    if (f) Object.assign(f, { after: e.after, at: e.at });
    else plan.fields.set(e.property, { property: e.property, before: (e.before ?? null) as Props[string] | null, after: (e.after ?? null) as Props[string] | null, at: e.at });
  }

  const rowIds = [...plans.keys()];
  const rows = new Map(
    (await db.select({ id: pages.id, title: pages.title, props: pages.props, deletedAt: pages.deletedAt }).from(pages).where(inArray(pages.id, rowIds))).map((r) => [r.id, r]),
  );
  const people = await names(peopleIn(entries));

  /** De laatste wijziging aan dit veld hierna, buiten deze regels: wie zette er iets anders in? */
  const changedAfter = async (rowId: string, property: string, since: Date) => {
    const [later] = await db
      .select({ actorId: itemActivity.actorId, at: itemActivity.at })
      .from(itemActivity)
      .where(
        and(
          eq(itemActivity.rowId, rowId),
          eq(itemActivity.kind, "updated"),
          eq(itemActivity.property, property),
          gt(itemActivity.at, since),
          notInArray(itemActivity.id, ids),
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
          const later = await changedAfter(rowId, f.property, f.at);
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
