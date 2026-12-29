import "server-only";
import { t } from "./teksten";
import { and, asc, eq, gte, inArray, isNull, max, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { boardRules, itemActivity, pages, rowAssignees, spaces, users } from "@/db/schema";
import { can } from "./permissions";
import type { PersonalDatabases } from "./personal";
import { AccessError, batchDatabaseAccess, batchPageAccess, getPageAccess, loadBoardRules, nietOnderSjabloon, requirePageLevel, restoreTree, trashTree, type CurrentUser, type PageAccess, type PageMeta, getPageAccessCached } from "./access";
import {
  BoardPermissionError,
  NO_LIMITS,
  canSeeRow,
  checkItemChange,
  groupOf,
  groupPropertyOf,
  mergeBoardSchema,
  moveGroup,
  redactProps,
  redactRows,
  redactSchema,
  resolveBoardPerms,
  type BoardPerms,
  type BoardRule,
} from "./board-model";
import {
  addDays,
  cleanValue,
  columnFits,
  textTooLong,
  dayOf,
  firstOfType,
  isComputed,
  statusGroupOf,
  withDefaults,
  withOneDeadline,
  deadlineReader,
  type DateValue,
  type DbSchema,
  type Props,
  type Row,
  isNotesDatabase,
  isSubitemRow,
  schemaForLevel,
  startSubitems,
  subitemProperty,
  type StatusGroup,
  type Property,
  renameInFormulas,
  withoutProperties,
  completedPatch,
} from "./db-model";
import { dbSchemaSchema } from "./db-validation";
import { voorGedeeldeNotitie } from "./notes-model";
import { compactTitle, MIN_TITLE_CHARS, similarTitles } from "./similar-titles";
import { makeDbSchema, type DbTemplate } from "./db-templates";
import type { RelatedDb } from "./db-compute";

export interface DatabaseData {
  id: string;
  title: string;
  schema: DbSchema;
  rows: Row[];
  canEdit: boolean;
  /** Actieve collega's (voor het persoonsveld) en iedereen die in de rijen genoemd wordt; awayUntil als ze afwezig zijn (R39). */
  people: { id: string; name: string; awayUntil?: string | null }[];
  /** Databases waar relatievelden naar wijzen en die jij mag lezen, met hun rijen (voor titels en samentellingen). */
  related: Record<string, RelatedDb>;
  /** Jij mag velden en weergaven aanpassen (bewerkrecht, en bij een vergrendelde database volledige toegang). */
  canEditSchema: boolean;
  /** Volledige toegang: mag de database vergrendelen en ontgrendelen. */
  canManage: boolean;
  /** Alleen bij borden: wat jij binnen het bord mag (en voor wie volledige toegang heeft: alle regels). */
  board?: BoardAccess;
  /** Open gesprekken (reacties/updates) per rij; rijen zonder staan er niet in. */
  commentCounts?: Record<string, number>;
  /** Tijdregistratie per rij (alleen als de database een veld Tijdregistratie heeft). */
  time?: Record<string, import("./time-tracking").TimeTotals>;
  /** Alleen bij notities (TickTick-weergave of een notitiedatabase): het begin van de tekst per rij, voor de notitielijst. */
  previews?: Record<string, string>;
  /** Vanaf hier vraagt de browser de wijzigingen op (R5). Ondoorzichtig: tijdstip van de server en versie van het schema. */
  cursor?: string;
}

/** Hoe het bord geladen wordt (R5). Zonder opties: alles, zoals de API, Notities en grafieken het nodig hebben. */
export interface LoadOptions {
  /** Archiefgroepen niet meesturen, behalve `loadedGroups` (het bord in de browser). */
  lazyArchive?: boolean;
  loadedGroups?: string[];
  /** Zelf-relatie (zoals subitems) niet dubbel over de lijn sturen; de browser vult hem zelf uit `rows`. */
  omitSelfRelated?: boolean;
  /** Altijd tekst-voorvertoningen meegeven in één query met de rijen (o.a. To Do / Kalender op /notities). */
  includePreviews?: boolean;
}

/** De archiefgroepen die nu niet mee hoeven. */
function skippedGroups(schema: DbSchema, opts: LoadOptions): Set<string> {
  if (!opts.lazyArchive || !schema.board) return new Set();
  const gp = schema.properties.find((p) => p.id === schema.board!.groupProperty);
  const loaded = new Set(opts.loadedGroups ?? []);
  return new Set((gp?.options ?? []).filter((o) => o.archive && !loaded.has(o.id)).map((o) => o.id));
}

function hasParent(ref: SQL | null) {
  return ref
    ? sql<boolean>`coalesce(jsonb_typeof(${ref}) = 'array' AND ${ref} -> 0 IS NOT NULL, false)`
    : sql<boolean>`false`;
}

/** Een subitem volgt voor het archief de groep van zijn hoofditem, ook als het
 * zelf bij een andere groep staat. Koppel alleen aan een actief hoofditem op
 * dit bord. Een oude of ongeldige verwijzing valt terug op de eigen groep. */
function rowGroups(databaseId: string, schema: DbSchema) {
  const gp = schema.board!.groupProperty;
  const sub = subitemProperty(schema, databaseId);
  const value = (props: SQL) =>
    sql`CASE WHEN jsonb_typeof(${props} -> ${gp}) = 'string' THEN ${props} ->> ${gp} END`;
  const own = sql<string>`coalesce(${value(sql`pages.props`)}, '')`;
  const ref = sub && sql`pages.props -> ${sub.id}`;
  // Zoek alleen voor echte subitems een ouder op via de primaire sleutel.
  // Houd de controle op het bord in de projectie, zodat ook een net gevuld
  // bord geen herhaalde scans op parent_id veroorzaakt.
  const group = ref ? sql<string>`coalesce(CASE WHEN jsonb_typeof(${ref}) = 'array'
    AND (${ref} ->> 0) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN (SELECT CASE WHEN h.parent_id = ${databaseId} AND h.kind = 'row' AND h.deleted_at IS NULL
      THEN ${value(sql`h.props`)} END FROM ${pages} h WHERE h.id = (${ref} ->> 0)::uuid)
    END, ${own})` : own;
  return { group, isSubitem: hasParent(ref), own };
}

function archiveCounts(skip: Set<string>, perms: BoardPerms, counts: Record<string, number>) {
  const archived: Record<string, number> = {};
  for (const id of skip) if (perms.manage || !perms.hiddenGroups.has(id)) archived[id] = Object.hasOwn(counts, id) ? counts[id] : 0;
  return archived;
}

/** De eigen groep bepaalt de rechten, de groep van het hoofditem het archief.
 * We tellen per combinatie, zodat ook met subitems geen lijst met alle rijen nodig is. */
async function tally(schema: DbSchema, databaseId: string, perms: BoardPerms, skip: Set<string>) {
  const { group, isSubitem, own } = rowGroups(databaseId, schema);
  const query = db.select({
    own,
    archive: skip.size ? group : own,
    n: sql<number>`count(*)::int`,
    top: sql<number>`count(*) FILTER (WHERE NOT ${isSubitem})::int`,
  }).from(pages);
  const counts = await query
    .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt)))
    .groupBy(sql`1, 2`);
  let total = 0;
  const archived = archiveCounts(skip, perms, {});
  for (const row of counts) {
    if (!canSeeRow(schema, perms, { [schema.board!.groupProperty]: row.own })) continue;
    if (!skip.has(row.archive)) total += row.n;
    else if (Object.hasOwn(archived, row.archive)) archived[row.archive] += row.top;
  }
  return { total, archived };
}

/** Zoveel tekens van de inhoud per notitie in de lijst. */
export const PREVIEW_CHARS = 160;

/** Het begin van de tekst van elke rij (uit de zoekindex, dus zonder het document te openen). */
export async function rowPreviews(rowIds: string[]): Promise<Record<string, string>> {
  if (!rowIds.length) return {};
  const found = await db
    .select({ id: pages.id, text: sql<string>`left(regexp_replace(${pages.searchText}, '\\s+', ' ', 'g'), ${PREVIEW_CHARS})` })
    .from(pages)
    // Eén arrayparameter, ook bij duizenden toegewezen items.
    .where(sql`${pages.id} = ANY(${sql.param(rowIds)}::uuid[])`);
  return Object.fromEntries(found.filter((r) => r.text.trim()).map((r) => [r.id, r.text.trim()]));
}

export interface BoardAccess {
  manage: boolean;
  /** Kolommen en groepen die je ziet maar niet mag aanpassen. */
  readOnlyColumns: string[];
  readOnlyGroups: string[];
  /** Kolommen en groepen (die je ziet) waar een regel op staat: alleen wie volledige toegang heeft, richt die anders in. */
  lockedColumns: string[];
  lockedGroups: string[];
  /** Alleen voor wie volledige toegang heeft. */
  rules?: BoardRule[];
  /** Knoppen (automatiseringen met de trigger "knop") die je op items ziet. */
  buttons: { id: string; label: string }[];
  /** Aantal automatiseringen op dit bord. */
  automationCount: number;
  /** Archiefgroepen waarvan de items (nog) niet zijn meegestuurd, met het aantal items (R5). */
  archived?: Record<string, number>;
}

/** Wat deze gebruiker binnen een bord mag. Geen bord = geen beperkingen. */
async function boardPerms(
  user: CurrentUser, databaseId: string, schema: DbSchema, level: Parameters<typeof can.manage>[0],
  { showRules = false } = {},
) {
  // Beheerders hebben alle rechten. Alleen de bordweergave toont hun ook de regels zelf.
  if (!schema.board || (can.manage(level) && !showRules)) return { perms: NO_LIMITS, rules: [] as BoardRule[] };
  const rules = await loadBoardRules(databaseId);
  return { perms: resolveBoardPerms(rules, user.id, can.manage(level)), rules };
}

async function itemPerms(user: CurrentUser, databaseId: string, schema: DbSchema, level: Parameters<typeof can.manage>[0]) {
  return (await boardPerms(user, databaseId, schema, level)).perms;
}

/** Kolommen en groepen met een regel: die richt alleen iemand met volledige toegang anders in. */
function protectedTargets(rules: BoardRule[]) {
  return {
    columns: new Set(rules.filter((r) => r.targetType === "column").map((r) => r.targetId)),
    groups: new Set(rules.filter((r) => r.targetType === "group").map((r) => r.targetId)),
  };
}

/** Automatiseringen van een bord laten reageren op een wijziging. Mag de wijziging zelf nooit laten mislukken. */
async function fireItemEvent(user: CurrentUser, boardId: string, rowId: string, event: import("./automation-model").ItemEvent) {
  try {
    // Wat een automatisering daarop doet, hoort niet bij de bulkactie (besluit 13): "Alles terugdraaien" draait alleen
    // terug wat je zelf deed, net als Ongedaan maken in de browser.
    const { outsideActivityBatch } = await import("./activity-batch");
    return await outsideActivityBatch(async () => (await import("./automations")).onItemEvent({ boardId, rowId, actor: user, event }));
  } catch (e) {
    console.error("Automatiseringen uitvoeren mislukt:", e);
    return true; // Een eerdere actie kan al zijn gelukt. Lees het item voor de zekerheid opnieuw.
  }
}

/** 4.7: er kwam een update bij een item van een bord (vanuit src/lib/comments.ts). */
export async function fireCommentEvent(user: CurrentUser, rowId: string) {
  const [row] = await db.select({ parentId: pages.parentId, kind: pages.kind, title: pages.title, props: pages.props, deletedAt: pages.deletedAt }).from(pages).where(eq(pages.id, rowId));
  if (row?.kind !== "row" || !row.parentId || row.deletedAt) return;
  const state = { title: row.title, props: (row.props as Props | null) ?? {} };
  await fireItemEvent(user, row.parentId, rowId, { kind: "comment", before: state, after: state });
}

async function rowState(rowId: string) {
  const [r] = await db.select({ title: pages.title, props: pages.props }).from(pages).where(eq(pages.id, rowId));
  return r ? { title: r.title, props: (r.props as Props | null) ?? {} } : null;
}

function asAccessError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof BoardPermissionError) throw new AccessError(e.message);
    throw e;
  }
}

const rowColumns = {
  id: pages.id, title: pages.title, props: pages.props, createdAt: pages.createdAt, updatedAt: pages.updatedAt,
  createdBy: pages.createdBy, updatedBy: pages.updatedBy, position: pages.position,
};

function toRow(r: { id: string; title: string; props: unknown; createdAt: Date; updatedAt: Date; createdBy?: string | null; updatedBy?: string | null; position?: number }): Row {
  return {
    ...(r.position !== undefined ? { position: r.position } : {}),
    id: r.id,
    title: r.title,
    props: (r.props as Props | null) ?? {},
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    createdBy: r.createdBy ?? null,
    updatedBy: r.updatedBy ?? null,
  };
}

const previewText = sql<string>`left(regexp_replace(${pages.searchText}, '\\s+', ' ', 'g'), ${PREVIEW_CHARS})`;

/** Alleen de groepswaarde is nodig voor canSeeRow. Houd het JSON-type intact. */
export function visibilityProps(schema: DbSchema) {
  const group = groupPropertyOf(schema);
  return group
    ? sql<Props>`jsonb_build_object(${group.id}::text, ${pages.props} -> ${group.id}::text)`
    : sql<null>`null`;
}

type ArchiveFilter = { schema: DbSchema } & ({ groupId: string } | { skip: Set<string> });
async function rowsOf(databaseId: string, filter?: ArchiveFilter, previews = false) {
  const groups = filter && rowGroups(databaseId, filter.schema);
  const condition = groups && filter && ("skip" in filter
    ? notInArray(groups.group, [...filter.skip])
    : eq(groups.group, filter.groupId));
  const query = db.select({ ...rowColumns, ...(previews ? { preview: previewText } : {}) }).from(pages);
  return query
    .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt), condition))
    .orderBy(asc(pages.position), asc(pages.createdAt));
}

function parseSchema(page: { kind: string; dbSchema: unknown }): DbSchema {
  if (page.kind !== "database") throw new AccessError("Dit is geen bord.");
  return dbSchemaSchema.parse(page.dbSchema);
}

type BoardSource = RelatedDb & { canManage: boolean; linkedRows: Row[]; links: string[] };
type BlockRelations = "all" | "computed";

/** Borden samen ophalen zonder de extra gegevens voor een bewerkbare tabel, zoals
 * reacties, tijdregistratie en automatiseringen. Alleen toegankelijke bronnen gaan mee. */
async function boardSources(user: CurrentUser, ids: string[], block?: BlockRelations) {
  const result = new Map<string, BoardSource>();
  if (!ids.length) return result;
  const scopes = await databaseScopes(user, ids, { activeOnly: true });
  const allowed = [...scopes].flatMap(([id, scope]) => {
    const title = scope.title;
    if (title == null) return [];
    const visible = redactSchema(scope.schema, scope.perms);
    return [{ id, ...scope, title, visible, links: block ? relatedIds(visible, id, block) : [] }];
  });
  if (!allowed.length) return result;
  // Alleen voor een bord dat óók als relatie dient, hebben we de archiefrijen
  // nodig. Markeer die in dezelfde query zodat de blokken ze kunnen overslaan.
  const filters: SQL[] = [], archived: SQL[] = [];
  if (block) {
    const linked = new Set(allowed.flatMap(d => d.links.map(key => key.toLowerCase())));
    for (const { id, schema } of allowed) {
      const skip = [...skippedGroups(schema, { lazyArchive: true })];
      if (!skip.length) continue;
      const { group } = rowGroups(id, schema);
      if (linked.has(id)) archived.push(and(eq(pages.parentId, id), inArray(group, skip))!);
      else filters.push(or(ne(pages.parentId, id), notInArray(group, skip))!);
    }
  }
  const raw = await db.select({ ...rowColumns, databaseId: pages.parentId, ...(archived.length ? { archived: or(...archived)! } : {}) }).from(pages)
    .where(and(inArray(pages.parentId, allowed.map(t => t.id)), eq(pages.kind, "row"), isNull(pages.deletedAt), ...filters))
    // Onderling hoeven de borden niet gesorteerd te zijn. De volgorde binnen
    // de lijsten hieronder blijft dezelfde als bij rowsOf.
    .orderBy(asc(pages.position), asc(pages.createdAt));
  const byId = new Map<string, Row[]>();
  const archivedIds = new Set<string>();
  for (const row of raw) {
    if (row.archived) archivedIds.add(row.id);
    const id = row.databaseId!;
    let list = byId.get(id);
    if (!list) byId.set(id, (list = []));
    list.push(toRow(row));
  }
  for (const { id, title, level, schema: full, visible: schema, perms, links } of allowed) {
    const linkedRows = redactRows(byId.get(id) ?? [], full, perms);
    const rows = archivedIds.size ? linkedRows.filter(r => !archivedIds.has(r.id)) : linkedRows;
    result.set(id, { id, title, schema, rows, linkedRows, links, canCreate: can.edit(level), canManage: can.manage(level) });
  }
  return result;
}

function relatedIds(schema: DbSchema, selfId: string, mode: BlockRelations = "all") {
  // Blokken gebruiken de relaties alleen in computeRows. Formules kunnen via
  // een kolomnaam alle relaties lezen. Een samentelling noemt het veld zelf.
  const required = mode === "computed" && !schema.properties.some(p => p.type === "formula")
    ? new Set(schema.properties.flatMap(p => p.type === "rollup" && p.rollup ? [p.rollup.relation] : []))
    : null;
  const ids = new Set<string>();
  for (const p of schema.properties) {
    if (p.type !== "relation" || !p.relation || p.relation.databaseId === selfId) continue;
    if (!required || required.has(p.id)) ids.add(p.relation.databaseId);
  }
  return [...ids];
}

/** Bron voor grafieken, werkblokken en kalenders. De browser herstelt zelfrelaties.
 * Ook voor meerdere blokken op dezelfde pagina lezen we een gekoppeld bord maar één keer. */
export async function getBlockDatabases(user: CurrentUser, ids: string[], relations: BlockRelations = "all"): Promise<DatabaseData[]> {
  if (!ids.length) return [];
  const [sources, people] = await Promise.all([
    boardSources(user, [...new Set(ids)], relations),
    import("./away").then(m => m.activePeopleCached()),
  ]);
  const linked = [...new Set([...sources.values()].flatMap(d => d.links))];
  const asked = new Set(ids.map(id => id.toLowerCase()));
  const references = await getDatabaseRows(user, linked.filter(id => !asked.has(id.toLowerCase())));
  for (const key of linked) {
    const source = sources.get(key.toLowerCase());
    if (source) references[key] = asRelated(key, source);
  }
  return [...sources.values()].map(({ id, title, schema, rows, links, canCreate, canManage }) => {
    const related: Record<string, RelatedDb> = {};
    for (const key of links) {
      if (references[key]) related[key] = references[key];
    }
    const canEdit = Boolean(canCreate);
    return { id, title, schema, rows, people, related, canEdit, canManage, canEditSchema: canEdit && (!schema.locked || canManage) };
  });
}

function asRelated(id: string, source: BoardSource): RelatedDb {
  return { id, title: source.title, schema: source.schema, rows: source.linkedRows, canCreate: source.canCreate };
}

/** Lees alleen schema en rijen voor gerelateerde borden en notitielijsten.
 * Een ontbrekende of afgeschermde bron krijgt geen titel of rijen in het antwoord. */
export async function getDatabaseRows(user: CurrentUser, ids: string[]): Promise<Record<string, RelatedDb>> {
  if (!ids.length) return {};
  const sources = await boardSources(user, ids);
  const related: Record<string, RelatedDb> = {};
  for (const id of ids) {
    const source = sources.get(id.toLowerCase());
    if (source) related[id] = asRelated(id, source);
  }
  return related;
}

async function nextPosition(parentId: string) {
  const [row] = await db
    .select({ max: sql<number | null>`max(${pages.position})` })
    .from(pages)
    .where(eq(pages.parentId, parentId));
  return (row?.max ?? 0) + 1;
}

/** Het schema van een database, zonder rechtencontrole: alleen voor wie al bij een rij ervan mag (zoals een gedeelde notitie). */
export async function loadSchema(databaseId: string): Promise<DbSchema> {
  const [row] = await db.select({ kind: pages.kind, dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, databaseId));
  if (row?.kind !== "database") throw new AccessError("Dit is geen bord.");
  return dbSchemaSchema.parse(row.dbSchema);
}

// ---------------------------------------------------------------------------------------------
// Databases
// ---------------------------------------------------------------------------------------------

export async function createDatabase(
  user: CurrentUser,
  target: { parentId?: string | null; spaceId?: string },
  opts: { title?: string; template?: DbTemplate } = {},
) {
  let spaceId: string;
  let parentId: string | null = null;
  if (target.parentId) {
    const parent = await requirePageLevel(user, target.parentId, can.edit);
    if (parent.page.kind === "database") throw new AccessError("Een bord kan niet direct in een ander bord.");
    nietOnderSjabloon(parent.page);
    spaceId = parent.space.id;
    parentId = parent.page.id;
  } else if (target.spaceId) {
    const { getSpaceAccess } = await import("./access");
    const access = await getSpaceAccess(user, target.spaceId);
    if (!can.edit(access.level)) throw new AccessError("Je mag in deze ruimte geen pagina's maken.");
    spaceId = access.space.id;
  } else throw new AccessError("Geef aan waar het bord moet komen.");

  const template = opts.template ?? "leeg";
  const [page] = await db
    .insert(pages)
    .values({
      spaceId,
      parentId,
      kind: "database",
      title: opts.title ?? "",
      dbSchema: makeDbSchema(template),
      createdBy: user.id,
      updatedBy: user.id,
      position: parentId ? await nextPosition(parentId) : Date.now() / 1e9,
    })
    .returning({ id: pages.id });
  return page;
}

/** Heeft deze database een standaardsjabloon? Licht: laadt alleen het schema, niet de rijen. */
export async function hasDefaultTemplate(user: CurrentUser, databaseId: string): Promise<boolean> {
  const access = await getPageAccessCached(user, databaseId);
  if (access.page.kind !== "database") return false;
  return Boolean(parseSchema(access.page).templates?.some((t) => t.default));
}

/** De notitielijst bijwerken na het bewerken: alleen de voorvertoningen, zonder de hele database opnieuw te laden. */
export async function notePreviews(user: CurrentUser, databaseId: string): Promise<Record<string, string>> {
  const access = await getPageAccessCached(user, databaseId);
  const fullSchema = parseSchema(access.page);
  const [perms, found] = await Promise.all([
    itemPerms(user, databaseId, fullSchema, access.level),
    db.select({ id: pages.id, props: visibilityProps(fullSchema), preview: previewText })
      .from(pages)
      .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt), ne(pages.searchText, "")))
      .orderBy(asc(pages.position), asc(pages.createdAt)),
  ]);
  const out: Record<string, string> = {};
  for (const r of found) {
    if (!canSeeRow(fullSchema, perms, r.props)) continue;
    const t = r.preview?.trim();
    if (t) out[r.id] = t;
  }
  return out;
}

export async function getDatabase(user: CurrentUser, databaseId: string, opts: LoadOptions = {}): Promise<DatabaseData> {
  return (await loadDatabase(user, databaseId, opts, "refresh")).data;
}

/** Volledig leesbaar bord voor de API en exports, zonder de extra gegevens
 * voor de interactieve weergave (reactietellers, timers, voorvertoningen en live verversen). */
export async function getDatabaseForExport(user: CurrentUser, databaseId: string) {
  return (await loadDatabase(user, databaseId, {}, "export")).data;
}

export interface BoardTableData {
  columns?: import("./personal-columns").PrivateColumn[];
  placements?: import("./placements").Placement[];
}

/** Een nieuwe lezing van alleen de bordinstellingen. Ook bij ongedaan maken
 * of opnieuw opslaan na een conflict gelden de kolom- en groepsrechten. */
async function loadDatabaseInfo(user: CurrentUser, databaseId: string) {
  const { page, level } = await getPageAccess(user, databaseId);
  const full = parseSchema(page);
  const { perms, rules } = await boardPerms(user, databaseId, full, level);
  const schema = redactSchema(full, perms);
  const canEdit = can.edit(level) && !page.deletedAt;
  const info = { id: page.id, title: page.title, schema, canEditSchema: canEdit && (!schema.locked || can.manage(level)) };
  return { info, full, perms, rules, canEdit };
}

export async function getDatabaseInfo(user: CurrentUser, databaseId: string) {
  return (await loadDatabaseInfo(user, databaseId)).info;
}

/** Welke kolommen je op dit bord ziet maar niet mag invullen (kolomrechten). */
export async function readOnlyColumns(user: CurrentUser, databaseId: string): Promise<ReadonlySet<string>> {
  return (await loadDatabaseInfo(user, databaseId)).perms.readOnlyColumns;
}

/** Excel vergelijken en fotoaanvragen gebruiken alleen zichtbare hoofditems
 * in actieve groepen. Een lege selectie betekent geen rijen. */
export async function getActiveBoardItems(user: CurrentUser, databaseId: string, ids?: string[]) {
  const { info: { schema }, full, perms, canEdit } = await loadDatabaseInfo(user, databaseId);
  const group = groupPropertyOf(schema);
  const active = group?.options?.filter(o => !o.archive).map(o => o.id) ?? [];
  const sub = schema.properties.find(p => p.type === "relation" && p.subitems);
  const load = group && active.length && (!ids || ids.length);
  const [rows, people] = await Promise.all([
    load ? db.select(rowColumns).from(pages).where(and(
      eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt),
      ids ? inArray(pages.id, [...new Set(ids)]) : undefined,
      inArray(sql`CASE WHEN jsonb_typeof(${pages.props} -> ${group.id}) = 'string' THEN ${pages.props} ->> ${group.id} END`, active),
      sub ? sql`NOT ${hasParent(sql`${pages.props} -> ${sub.id}`)}` : undefined,
    )) : [],
    load && schema.properties.some(p => p.type === "person") ? import("./away").then(m => m.activePeopleCached()) : [],
  ]);
  return {
    schema, canEdit, rows: redactRows(rows.map(toRow), full, perms), people,
    readOnlyGroups: perms.readOnlyGroups, readOnlyColumns: [...perms.readOnlyColumns],
  };
}

export async function moveBoardGroup(user: CurrentUser, databaseId: string, groupId: string, targetId: string) {
  const { info: { schema, canEditSchema }, rules } = await loadDatabaseInfo(user, databaseId);
  const group = groupPropertyOf(schema);
  if (!canEditSchema || !group?.options) throw new AccessError(t("groep.ongeldig"));
  const options = moveGroup(group.options, groupId, targetId, [...protectedTargets(rules).groups]);
  if (options === group.options) throw new AccessError(t("groep.ongeldig"));
  await saveSchema(user, databaseId, { ...schema, properties: schema.properties.map(p => p === group ? { ...p, options } : p) }, schema);
  return { groups: options.map(o => o.id) };
}

/** Na invoer via de API zijn alleen de titels en zichtbare groepen nodig,
 * ook voor items uit een archiefgroep. Subitems tellen niet mee. */
export async function getSimilarItems(user: CurrentUser, databaseId: string, row: { id: string; title: string }) {
  const { info: { schema }, full, perms } = await loadDatabaseInfo(user, databaseId);
  if (compactTitle(row.title).length < MIN_TITLE_CHARS) return { schema, similar: [] };
  const sub = subitemProperty(schema, databaseId);
  const rows = await db.select({ id: pages.id, title: pages.title, props: visibilityProps(full) }).from(pages)
    .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt), ne(pages.id, row.id),
      sub ? sql`NOT ${hasParent(sql`${pages.props} -> ${sub.id}`)}` : undefined))
    .orderBy(asc(pages.position), asc(pages.createdAt));
  const names = new Map(groupPropertyOf(schema)?.options?.map((o) => [o.id, o.name]));
  const visible = rows.filter((r) => canSeeRow(full, perms, r.props));
  const similar = similarTitles(row.title, visible).map(({ id, title, props }) => {
    const group = names.get(groupOf(schema, props));
    return { id, title, ...(group ? { group } : {}) };
  });
  return { schema, similar };
}

/** De rij kwam al mee met getPageAccess. Controleer daarnaast de rechten op
 * de lijst zelf en scherm kolommen en groepen af zoals bij een volledig bord. */
export async function getDatabaseSelection(user: CurrentUser, databaseId: string, selection: PageMeta[]) {
  const { info, full, perms } = await loadDatabaseInfo(user, databaseId);
  const items = selection.filter(p => p.kind === "row" && p.parentId === info.id && !p.deletedAt);
  return { ...info, rows: redactRows(items.map(toRow), full, perms) };
}

/** Alleen voor de eerste weergave van een bord. De persoonlijke gegevens blijven los van
 * het gedeelde bord, zodat ze nooit in exports, automatiseringen of get_database belanden. */
export function getDatabaseForView(user: CurrentUser, databaseId: string) {
  return loadDatabase(user, databaseId, { lazyArchive: true, omitSelfRelated: true }, "view");
}

async function loadDatabase(user: CurrentUser, databaseId: string, opts: LoadOptions, mode: "view" | "refresh" | "export"): Promise<{
  data: DatabaseData; table?: BoardTableData;
}> {
  const access = await getPageAccessCached(user, databaseId);
  const fullSchema = parseSchema(access.page);
  const skip = skippedGroups(fullSchema, opts);
  const interactive = mode !== "export";
  const wantPreviews = interactive && (Boolean(opts.includePreviews) || fullSchema.views.some((v) => v.type === "ticktick") || isNotesDatabase(access.page.title));
  const hasTime = interactive && fullSchema.properties.some((p) => p.type === "timeTracking");
  const table = mode === "view" && !!fullSchema.board;
  const snapshot = interactive ? makeCursor(databaseId, { viewerId: table ? user.id : undefined, archive: skip.size ? fullSchema : undefined }) : undefined;
  const rights = boardPerms(user, databaseId, fullSchema, access.level, { showRules: true });
  const readable = rights.then(({ perms }) => redactSchema(fullSchema, perms));
  const [stamp, rawRows, people, { perms, rules }, schema, related, rawCommentCounts, rawTime, rawAutomations, tableData] = await Promise.all([
    snapshot,
    rowsOf(databaseId, skip.size ? { schema: fullSchema, skip } : undefined, wantPreviews),
    import("./away").then((m) => m.activePeopleCached()),
    rights,
    readable,
    readable.then(schema => getDatabaseRows(user, relatedIds(schema, databaseId))),
    interactive ? import("./comments").then((m) => m.openThreadCountsForDatabase(databaseId)) : undefined,
    hasTime ? import("./time-tracking").then((m) => m.timeTotalsForDatabase(user, databaseId)) : Promise.resolve(undefined),
    fullSchema.board ? import("./automations").then((m) => m.loadBoardAutomations(databaseId)) : Promise.resolve(undefined),
    table && snapshot ? Promise.all([snapshot, rights]).then(async ([state, { perms }]) => {
      const scope = { schema: fullSchema, level: access.level, perms };
      // Bij een tijdelijke fout kan de browser het ontbrekende deel opnieuw opvragen.
      const [columns, placements] = await Promise.all([
        state.has_columns ? import("./personal-columns").then(m => m.listPrivateColumns(user, databaseId, scope)).catch(() => undefined) : [],
        state.has_links ? import("./placements").then(m => m.placementRows(user, databaseId, scope)).catch(() => undefined) : [],
      ]);
      return { columns, placements };
    }) : undefined,
  ]);
  const rows = redactRows(rawRows.map(toRow), fullSchema, perms);
  const canEdit = can.edit(access.level) && !access.page.deletedAt;

  const filteredOut = interactive && (skip.size > 0 || rows.length !== rawRows.length);
  const visibleIds = filteredOut ? new Set(rows.map((r) => r.id)) : null;

  let previews: Record<string, string> | undefined;
  if (wantPreviews) {
    previews = {};
    for (const r of rawRows) {
      if (filteredOut && !visibleIds!.has(r.id)) continue;
      const t = r.preview?.trim();
      if (t) previews[r.id] = t;
    }
  }

  let commentCounts = rawCommentCounts;
  if (filteredOut && rawCommentCounts) {
    commentCounts = {};
    for (const [id, n] of Object.entries(rawCommentCounts)) if (visibleIds!.has(id)) commentCounts[id] = n;
  }

  let time = schema.properties.some((p) => p.type === "timeTracking") ? rawTime : undefined;
  if (time && filteredOut) {
    const kept: typeof time = {};
    for (const [id, t] of Object.entries(time)) if (visibleIds!.has(id)) kept[id] = t;
    time = kept;
  }

  const autoSum =
    fullSchema.board && rawAutomations
      ? (await import("./automations")).summarizeBoardAutomations(rawAutomations, fullSchema, perms)
      : undefined;

  if (!opts.omitSelfRelated && schema.properties.some(p => p.type === "relation" && p.relation?.databaseId === databaseId)) {
    related[databaseId] = { id: databaseId, title: access.page.title, schema, rows, canCreate: canEdit };
  }

  const data: DatabaseData = {
    id: databaseId,
    title: access.page.title,
    schema,
    rows,
    canEdit,
    canEditSchema: canEdit && (!schema.locked || can.manage(access.level)),
    canManage: can.manage(access.level),
    people,
    related,
    ...(commentCounts && { commentCounts }),
    ...(previews !== undefined ? { previews } : {}),
    ...(time !== undefined ? { time } : {}),
    ...(fullSchema.board && autoSum
      ? {
          board: {
            manage: perms.manage,
            readOnlyColumns: [...perms.readOnlyColumns].filter((id) => !perms.hiddenColumns.has(id)),
            readOnlyGroups: [...perms.readOnlyGroups].filter((id) => !perms.hiddenGroups.has(id)),
            lockedColumns: rules.filter((r) => r.targetType === "column" && !perms.hiddenColumns.has(r.targetId)).map((r) => r.targetId),
            lockedGroups: rules.filter((r) => r.targetType === "group" && !perms.hiddenGroups.has(r.targetId)).map((r) => r.targetId),
            ...(perms.manage ? { rules } : {}),
            ...autoSum,
            ...(skip.size ? { archived: archiveCounts(skip, perms, stamp?.groups ?? {}) } : {}),
          },
        }
      : {}),
    ...(stamp && { cursor: stamp.cursor }),
  };
  return { data, table: tableData };
}

/** De items van één (archief)groep, als je hem openklapt (R5). */
export async function getGroupRows(user: CurrentUser, databaseId: string, groupId: string) {
  const access = await getPageAccessCached(user, databaseId);
  const fullSchema = parseSchema(access.page);
  const gp = fullSchema.board?.groupProperty;
  if (!gp) throw new AccessError("Dit is geen bord.");
  const [perms, raw] = await Promise.all([
    itemPerms(user, databaseId, fullSchema, access.level),
    rowsOf(databaseId, { schema: fullSchema, groupId }),
  ]);
  if (!perms.manage && perms.hiddenGroups.has(groupId)) return { rows: [] as Row[], commentCounts: {} as Record<string, number> };
  const rows = redactRows(raw.map(toRow), fullSchema, perms);
  const ids = rows.map((r) => r.id);
  const schema = redactSchema(fullSchema, perms);
  const [commentCounts, time] = await Promise.all([
    ids.length ? import("./comments").then((m) => m.openThreadCounts(ids)) : Promise.resolve({}),
    ids.length && schema.properties.some((p) => p.type === "timeTracking") ? import("./time-tracking").then((m) => m.timeTotals(user, ids)) : Promise.resolve(undefined),
  ]);
  return {
    rows,
    commentCounts,
    ...(time !== undefined ? { time } : {}),
  };
}

/** Wat er sinds `since` veranderde in een database (R5): de browser voegt het samen met wat hij al heeft. */
export interface DatabaseChanges {
  cursor: string;
  /** Gewijzigde of nieuwe rijen die je ziet, zoals ze nu zijn. */
  rows: Row[];
  /** Rijen die weg zijn: verwijderd, verplaatst naar een (niet geladen) archiefgroep of niet meer zichtbaar voor jou. */
  removed: string[];
  /** Zoveel rijen hoort de browser na het samenvoegen te hebben; klopt het niet, dan laadt hij alles opnieuw. */
  total: number;
  /** Het schema (velden, weergaven, groepen) veranderde: alles opnieuw laden. */
  schemaChanged: boolean;
  commentCounts: Record<string, number>;
  previews?: Record<string, string>;
  time?: Record<string, import("./time-tracking").TimeTotals>;
  archived?: Record<string, number>;
}

/**
 * Het tijdstip van de server plus de versie van het schema (changed_at van de database zelf, tot op de microseconde).
 * Een rij die tijdens het ophalen verandert, komt de volgende keer mee door de marge hieronder.
 */
async function makeCursor(databaseId: string, { viewerId, count, archive }: { viewerId?: string; count?: boolean; archive?: DbSchema }) {
  // Twee indexcontroles in de bestaande query. Een bord zonder deze extra's heeft
  // zo geen extra databaseverzoeken en ook geen tweede laadronde na het openen.
  const flags = viewerId ? sql`,
      EXISTS (SELECT 1 FROM personal_columns WHERE board_id = ${databaseId} AND user_id = ${viewerId}) AS has_columns,
      EXISTS (SELECT 1 FROM board_placements WHERE board_id = ${databaseId}) AS has_links` : sql``;
  // Bij live verversen hoort de telling bij hetzelfde meetmoment. Bespaar een
  // extra retour naar de database als er geen groepen apart geteld hoeven te worden.
  const total = count ? sql`, (SELECT count(*)::int FROM pages
    WHERE parent_id = ${databaseId} AND kind = 'row' AND deleted_at IS NULL) AS total` : sql``;
  // Alleen hoofditems tellen op de kop van een dichte archiefgroep. Voor
  // die telling volstaat de eigen groep en is geen koppeling aan de ouder nodig.
  let groups = sql``;
  if (archive) {
    const { own, isSubitem } = rowGroups(databaseId, archive);
    groups = sql`, (SELECT jsonb_object_agg(g, n) FROM (
      SELECT ${own} AS g, count(*)::int AS n FROM ${pages}
      WHERE parent_id = ${databaseId} AND kind = 'row' AND deleted_at IS NULL AND NOT ${isSubitem}
      GROUP BY 1
    ) counts) AS groups`;
  }
  const [r] = await db.execute<{ now: string; schema_at: string | null; has_columns?: boolean; has_links?: boolean; total?: number; groups?: Record<string, number> | null }>(
    sql`SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS now,
        (SELECT changed_at::text FROM pages WHERE id = ${databaseId}) AS schema_at${flags}${total}${groups}`,
  );
  return { cursor: `${r.now}|${r.schema_at ?? ""}`, has_columns: r.has_columns, has_links: r.has_links, total: r.total, groups: r.groups };
}

/** Marge voor transacties die vóór `since` begonnen maar pas later zichtbaar werden. Dubbel ophalen kan geen kwaad. */
const CHANGE_OVERLAP_MS = 5_000;

export async function getDatabaseChanges(user: CurrentUser, databaseId: string, since: string, opts: LoadOptions = {}): Promise<DatabaseChanges> {
  const access = await getPageAccessCached(user, databaseId);
  const fullSchema = parseSchema(access.page);
  const [at, schemaAt] = since.split("|");
  const from = new Date(new Date(at).getTime() - CHANGE_OVERLAP_MS);
  if (Number.isNaN(from.getTime())) throw new AccessError("Ongeldig tijdstip.");
  const skip = skippedGroups(fullSchema, opts);
  const groups = skip.size ? rowGroups(databaseId, fullSchema) : null;
  const query = db.select({ ...rowColumns, deletedAt: pages.deletedAt, archive: groups?.group ?? sql<string>`''` }).from(pages);
  const [{ cursor, total: active }, perms, changed] = await Promise.all([
    makeCursor(databaseId, { count: !skip.size }),
    itemPerms(user, databaseId, fullSchema, access.level),
    query
      .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), sql`${pages.changedAt} > ${from.toISOString()}`)),
  ]);
  // Het schema (of de titel) veranderde, of de database is weg: dan laadt de browser alles opnieuw.
  if (!schemaAt || cursor.split("|")[1] !== schemaAt || access.page.deletedAt) {
    return { cursor, rows: [], removed: [], total: 0, commentCounts: {}, schemaChanged: true };
  }
  const needsTally = skip.size > 0 || (!perms.manage && perms.hiddenGroups.size > 0);
  const { total, archived } = needsTally
    ? await tally(fullSchema, databaseId, perms, skip)
    : { total: active!, archived: {} };
  const rows: Row[] = [];
  const removed: string[] = [];
  for (const r of changed) {
    const row = toRow(r);
    if (r.deletedAt || !canSeeRow(fullSchema, perms, row.props) || skip.has(r.archive)) removed.push(row.id);
    else rows.push(row);
  }
  const visible = redactRows(rows, fullSchema, perms);
  const ids = visible.map((r) => r.id);
  const schema = redactSchema(fullSchema, perms);
  const [commentCounts, previews, time] = ids.length
    ? await Promise.all([
        import("./comments").then((m) => m.openThreadCounts(ids)),
        schema.views.some((v) => v.type === "ticktick") || isNotesDatabase(access.page.title) ? rowPreviews(ids) : Promise.resolve(undefined),
        schema.properties.some((p) => p.type === "timeTracking") ? import("./time-tracking").then((m) => m.timeTotals(user, ids)) : Promise.resolve(undefined),
      ])
    : [{}, undefined, undefined];
  return {
    cursor,
    rows: visible,
    removed,
    total,
    schemaChanged: false,
    commentCounts,
    ...(previews !== undefined ? { previews } : {}),
    ...(time !== undefined ? { time } : {}),
    ...(skip.size ? { archived } : {}),
  };
}

/** Velden en weergaven opslaan. Waarden van verwijderde velden blijven in de rijen staan, maar worden niet meer getoond. */
export class SchemaConflictError extends Error {
  constructor() {
    super("Iemand anders heeft dit bord net aangepast. Herlaad en probeer het opnieuw.");
  }
}

/**
 * Velden en weergaven opslaan. Met `base` (het schema waarop de wijziging is gebaseerd) wordt een
 * opslag geweigerd als iemand anders het schema intussen heeft veranderd, zodat niemand ongemerkt
 * andermans nieuwe velden of weergaven overschrijft.
 */
/**
 * Gearchiveerde groepen (1.64): de server onthoudt wanneer en door wie een groep in het archief ging (voor het archief),
 * en wist dat weer bij terugzetten. Wat de browser of de API daarover meestuurt, telt niet.
 */
function stampArchivedGroups(current: DbSchema, next: DbSchema, userId: string, now: Date): DbSchema {
  const gp = current.board?.groupProperty;
  const before = new Map((current.properties.find((p) => p.id === gp)?.options ?? []).map((o) => [o.id, o]));
  return {
    ...next,
    properties: next.properties.map((p) =>
      p.id !== gp
        ? p
        : {
            ...p,
            options: p.options?.map(({ archivedAt: _a, archivedBy: _b, ...o }) => {
              if (!o.archive) return o;
              const was = before.get(o.id);
              if (was?.archive) return { ...o, ...(was.archivedAt ? { archivedAt: was.archivedAt } : {}), ...(was.archivedBy ? { archivedBy: was.archivedBy } : {}) };
              return { ...o, archivedAt: now.toISOString(), archivedBy: userId };
            }),
          },
    ),
  };
}

export async function saveSchema(
  user: CurrentUser,
  databaseId: string,
  schema: unknown,
  base?: unknown,
  /**
   * `templates: true`: de meegestuurde sjablonen opslaan. Anders blijven de sjablonen zoals ze zijn, zodat een
   * weergave of veld aanpassen (in de app of via de API, die geen sjablonen meestuurt) ze nooit wist of terugzet.
   * Sjablonen wijzig je via src/lib/row-templates.ts.
   */
  opts: { templates?: boolean } = {},
) {
  const access = await requirePageLevel(user, databaseId, can.edit);
  if (access.page.kind !== "database") throw new AccessError("Dit is geen bord.");
  let clean = dbSchemaSchema.parse(schema);
  // De prullenbak van weergaven houdt de server zelf bij (bij verwijderen); die telt niet mee voor een conflict, anders
  // botst de volgende wijziging na het verwijderen van een weergave met jezelf.
  // Net zo: wanneer en door wie een groep gearchiveerd is (stampArchivedGroups) zet de server zelf.
  const comparable = (s: DbSchema) =>
    JSON.stringify({
      ...s,
      viewTrash: undefined,
      properties: s.properties.map((p) => (p.options?.some((o) => o.archivedAt || o.archivedBy) ? { ...p, options: p.options.map(({ archivedAt: _a, archivedBy: _b, ...o }) => o) } : p)),
    });
  const expected = base === undefined ? null : comparable(dbSchemaSchema.parse(base));
  // Een relatie mag alleen naar een database die jij kunt lezen.
  for (const p of clean.properties) {
    if (p.type !== "relation") continue;
    if (!p.relation) throw new AccessError(`Kies bij "${p.name}" met welk bord hij koppelt.`);
    if (p.relation.databaseId === databaseId) continue;
    const target = await getPageAccessCached(user, p.relation.databaseId).catch(() => null);
    if (target?.page.kind !== "database") throw new AccessError(`"${p.name}" wijst naar een bord dat je niet kunt openen.`);
  }
  let savedPerms: BoardPerms = NO_LIMITS;
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, databaseId)).for("update");
    const current = dbSchemaSchema.parse(row?.dbSchema);
    // Bord: wie niet alles ziet, kreeg een ingekort schema; vergelijk en voeg samen op dat niveau.
    const { perms, rules } = await boardPerms(user, databaseId, current, access.level);
    savedPerms = perms;
    if (expected !== null && comparable(redactSchema(current, perms)) !== expected) throw new SchemaConflictError();
    // Verwijderde weergaven bewaart de server zelf (30 dagen, hooguit 20); terugzetten = de weergave weer meesturen.
    const now = new Date();
    const keptIds = new Set(clean.views.map((v) => v.id));
    const removed = current.views.filter((v) => !keptIds.has(v.id)).map((v) => ({ ...v, deletedAt: now.toISOString(), deletedBy: user.id }));
    const trash = [...removed, ...(current.viewTrash ?? []).filter((v) => !keptIds.has(v.id) && now.getTime() - Date.parse(v.deletedAt) < 30 * 86_400_000)].slice(0, 20);
    clean = { ...clean, viewTrash: trash.length ? trash : undefined };
    if (!opts.templates) clean = { ...clean, templates: current.templates };
    if (current.board) {
      const prot = protectedTargets(rules);
      clean = dbSchemaSchema.parse(mergeBoardSchema(current, clean, perms, prot.columns, prot.groups));
      const gp = clean.properties.find((p) => p.id === current.board!.groupProperty);
      if (gp?.type !== "select") throw new AccessError("De kolom Groep van een bord kan niet weg of van type veranderen.");
    }
    // R41: een verdwenen veld laat niets achter dat ernaar wijst, en hernoemen neemt formules mee.
    const keptProps = new Set(clean.properties.map((p) => p.id));
    const removedProps = current.properties.filter((p) => !keptProps.has(p.id)).map((p) => p.id);
    clean = withoutProperties(clean, removedProps);
    const renames = new Map<string, string>();
    for (const p of clean.properties) {
      const before = current.properties.find((c) => c.id === p.id);
      if (before && before.name !== p.name) renames.set(before.name, p.name);
    }
    clean = renameInFormulas(clean, renames);
    if (current.board) clean = stampArchivedGroups(current, clean, user.id, now);
    // Een formulier voor iedereen in Homebase openzetten mag alleen wie volledige toegang heeft.
    const openForms = (sch: DbSchema) => new Set(sch.views.filter((v) => v.type === "form" && v.form?.audience === "everyone").map((v) => v.id));
    const before = openForms(current);
    if ([...openForms(clean)].some((id) => !before.has(id)) && !can.manage(access.level)) {
      throw new AccessError("Een formulier voor iedereen in Homebase kan alleen iemand met volledige toegang openzetten.");
    }
    // Vergrendeld: alleen wie volledige toegang heeft, past velden en weergaven aan (en zet het slot om).
    if ((current.locked || Boolean(clean.locked) !== Boolean(current.locked)) && !can.manage(access.level)) {
      throw new AccessError("Dit bord is vergrendeld. Vraag iemand met volledige toegang om kolommen of weergaven aan te passen.");
    }
    await tx.update(pages).set({ dbSchema: clean, updatedBy: user.id, updatedAt: new Date() }).where(eq(pages.id, databaseId));
    if (removedProps.length) await (await import("./property-usage")).afterPropertiesRemoved(tx, databaseId, removedProps);
    // Nieuw ID-veld: bestaande rijen krijgen een nummer in de volgorde waarin ze staan.
    for (const p of clean.properties) {
      if (p.type !== "id" || current.properties.some((c) => c.id === p.id)) continue;
      await tx.execute(sql`
        UPDATE pages SET props = jsonb_set(coalesce(pages.props, '{}'::jsonb), ARRAY[${p.id}], to_jsonb(s.n))
        FROM (SELECT id, row_number() OVER (ORDER BY position, created_at) AS n FROM pages WHERE parent_id = ${databaseId} AND kind = 'row') s
        WHERE pages.id = s.id`);
    }
    // Nieuw veld Afgerond op (R55): rijen die al klaar zijn, krijgen het moment waarop de status op klaar kwam, als
    // het activiteitenlog dat weet. Anders blijft het leeg (geen gok).
    const newDone = clean.properties.filter((p) => p.type === "completedTime" && !current.properties.some((c) => c.id === p.id));
    if (newDone.length) {
      const rows = await tx.select({ id: pages.id, props: pages.props }).from(pages).where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row")));
      for (const r of rows) {
        const props = (r.props ?? {}) as Props;
        const level = schemaForLevel(clean, isSubitemRow(clean, props));
        const status = firstOfType(level, "status");
        if (!status || statusGroupOf(status, props[status.id] ?? null) !== "done") continue;
        const [last] = await tx.execute<{ at: string }>(sql`
          SELECT at FROM item_activity WHERE row_id = ${r.id} AND property = ${status.id} AND kind = 'updated' ORDER BY at DESC LIMIT 1`);
        if (!last) continue;
        const patch = Object.fromEntries(newDone.filter((p) => level.properties.some((l) => l.id === p.id)).map((p) => [p.id, new Date(last.at).toISOString()]));
        if (Object.keys(patch).length) await tx.execute(sql`UPDATE pages SET props = coalesce(props, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb WHERE id = ${r.id}`);
      }
    }
  });
  // Wie niet alles ziet, krijgt ook nu alleen terug wat hij mag zien.
  return redactSchema(clean, savedPerms);
}

/** Eén keuze toevoegen aan een veld, zonder de rest van het schema mee te sturen (vanuit een cel of rijpagina). */
export async function addOption(user: CurrentUser, databaseId: string, propertyId: string, option: unknown) {
  const access = await requirePageLevel(user, databaseId, can.edit);
  if (access.page.kind !== "database") throw new AccessError("Dit is geen bord.");
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, databaseId)).for("update");
    const current = dbSchemaSchema.parse(row?.dbSchema);
    const { perms, rules } = await boardPerms(user, databaseId, current, access.level);
    if (!perms.manage && (perms.readOnlyColumns.has(propertyId) || protectedTargets(rules).columns.has(propertyId))) {
      throw new AccessError("Je mag de keuzes van deze kolom niet aanpassen.");
    }
    // Vergrendeld: een nieuwe keuze is ook het veld aanpassen; dat mag alleen wie volledige toegang heeft (zoals saveSchema).
    if (current.locked && !can.manage(access.level)) {
      throw new AccessError("Dit bord is vergrendeld. Vraag iemand met volledige toegang om een nieuwe keuze toe te voegen.");
    }
    const next = dbSchemaSchema.parse({
      ...current,
      properties: current.properties.map((p) =>
        p.id === propertyId && !(p.options ?? []).some((o) => o.id === (option as { id?: string })?.id)
          ? { ...p, options: [...(p.options ?? []), option] }
          : p,
      ),
    });
    await tx.update(pages).set({ dbSchema: next, updatedBy: user.id, updatedAt: new Date() }).where(eq(pages.id, databaseId));
    return redactSchema(next, perms);
  });
}

// ---------------------------------------------------------------------------------------------
// Rijen
// ---------------------------------------------------------------------------------------------

export function cleanProps(schema: DbSchema, input: Record<string, unknown>): Props {
  const out: Props = {};
  for (const [key, value] of Object.entries(input)) {
    const prop = schema.properties.find((p) => p.id === key);
    // Uitgerekende velden en het ID vult Homebase zelf; die kun je niet zetten.
    if (!prop || isComputed(prop.type)) continue;
    // Te lange tekst weigeren in plaats van stil afkappen (dat was dataverlies zonder melding).
    const tooLong = textTooLong(prop, value);
    if (tooLong) throw new AccessError(tooLong);
    out[key] = cleanValue(prop, value);
  }
  return out;
}

/** Wie er in een persoonsveld bij is gekomen (voor een melding). */
function addedPeople(schema: DbSchema, before: Props, after: Props): string[] {
  const out = new Set<string>();
  for (const p of schema.properties) {
    if (p.type !== "person" || !(p.id in after)) continue;
    const old = new Set((before[p.id] as string[] | undefined) ?? []);
    for (const id of (after[p.id] as string[] | undefined) ?? []) if (!old.has(id)) out.add(id);
  }
  return [...out];
}

async function notifyAssigned(user: CurrentUser, rowId: string, databaseId: string, people: string[], schema?: DbSchema) {
  // notify slaat de afzender altijd over. Dat scheelt ook de voorafgaande rechtencontrole.
  people = people.filter(id => id !== user.id);
  if (!people.length) return;
  // Bord: geen melding aan wie het item (in een afgeschermde groep) niet kan openen.
  if (schema?.board) {
    const found = await db.select({ id: users.id, isAdmin: users.isAdmin, active: users.active, name: users.name, email: users.email }).from(users).where(inArray(users.id, people));
    const ok = await Promise.all(found.map((u) => getPageAccess(u, rowId).then(() => u.id, () => null)));
    people = ok.filter((x): x is string => Boolean(x));
    if (!people.length) return;
  }
  const { notify } = await import("./notifications");
  await notify({ userIds: people, actor: user, kind: "assigned", pageId: rowId, details: { databaseId } });
}

/** Relaties alleen naar bestaande rijen in de gekoppelde database, en alleen als jij die database kunt lezen. */
async function checkRelations(user: CurrentUser, schema: DbSchema, props: Props) {
  const targets = new Map<string, { column: string; ids: string[] }[]>();
  for (const p of schema.properties) {
    const ids = props[p.id];
    if (p.type !== "relation" || !p.relation || !Array.isArray(ids) || !ids.length) continue;
    const columns = targets.get(p.relation.databaseId) ?? [];
    columns.push({ column: p.id, ids: ids as string[] });
    targets.set(p.relation.databaseId, columns);
  }
  for (const [databaseId, columns] of targets) {
    const { page, level } = await getPageAccessCached(user, databaseId);
    const targetSchema = parseSchema(page);
    const perms = await itemPerms(user, databaseId, targetSchema, level);
    const ids = [...new Set(columns.flatMap(c => c.ids))];
    const found = await db
      .select({ id: pages.id, props: visibilityProps(targetSchema) })
      .from(pages)
      .where(and(inArray(pages.id, ids), eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt)));
    const ok = new Set(found.filter((f) => canSeeRow(targetSchema, perms, f.props)).map((f) => f.id));
    for (const c of columns) props[c.column] = c.ids.filter((id) => ok.has(id));
  }
}

/**
 * Een subitem toevoegen onder een item van een bord. De eerste keer zet dat de subitems aan, met eigen kolommen
 * (Eigenaar, Status, Deadline; zie startSubitems). Het subitem komt in dezelfde groep als zijn hoofditem.
 */
export async function addSubitem(user: CurrentUser, parentId: string, input: { title?: string; props?: Record<string, unknown> } = {}) {
  const parent = await getPageAccess(user, parentId);
  if (parent.page.kind !== "row" || !parent.page.parentId) throw new AccessError("Een subitem hoort onder een item van een bord.");
  const databaseId = parent.page.parentId;
  const { info, full, perms } = await loadDatabaseInfo(user, databaseId);
  if (!info.schema.board) throw new AccessError("Subitems kunnen alleen op een bord.");
  // De rechtencontrole heeft het hoofditem al geladen. Pas dezelfde filters toe als bij het openen van het bord.
  const [parentRow] = parent.page.deletedAt ? [] : redactRows([toRow(parent.page)], full, perms);
  if (!parentRow) throw new AccessError("Dit item bestaat niet (meer).");
  if (isSubitemRow(info.schema, parentRow.props)) throw new AccessError("Een subitem kan zelf geen subitems hebben.");
  let schema = info.schema;
  if (!subitemProperty(schema, databaseId)) {
    schema = startSubitems(schema, databaseId).schema;
    await saveSchema(user, databaseId, schema, info.schema);
  }
  const prop = subitemProperty(schema, databaseId)!;
  const group = schema.board!.groupProperty;
  return createRow(user, databaseId, { title: input.title, props: { [group]: parentRow.props[group] ?? null, ...input.props, [prop.id]: [parentId] } });
}

export async function createRow(
  user: CurrentUser,
  databaseId: string,
  input: { title?: string; props?: Record<string, unknown> },
  /**
   * Alleen voor src/lib/forms.ts en src/lib/lijst-delen.ts: die hebben al bepaald dat deze persoon hier iets mag
   * toevoegen (via een formulier, of met `lijst` in een notitielijst die met hem gedeeld is).
   */
  viaForm?: { spaceId: string; lijst?: true },
  /**
   * `quiet`: een rij voor de geschiedenis (het afgevinkte exemplaar van een herhalende taak). Geen melding
   * "toegewezen" aan wie erin staat en geen automatiseringen ("item gemaakt"): er is niets nieuws gebeurd.
   */
  opts: { quiet?: boolean } = {},
) {
  const access = viaForm
    ? { space: { id: viaForm.spaceId }, page: { kind: "database" as const, deletedAt: null }, level: "edit" as const }
    : await requirePageLevel(user, databaseId, can.edit);
  if (access.page.kind !== "database" || access.page.deletedAt) throw new AccessError("Hier kun je geen item toevoegen.");
  const schema = "dbSchema" in access.page ? parseSchema(access.page) : await loadSchema(databaseId);
  const given = cleanProps(schema, input.props ?? {});
  // Een formulier vraagt alleen wat de maker erin zette; rechten per kolom gelden daar niet.
  const perms = viaForm ? NO_LIMITS : await itemPerms(user, databaseId, schema, access.level);
  asAccessError(() => checkItemChange(schema, perms, given, null));
  const props = withDefaults(schema, given);
  // Bord: een nieuw item zonder groep komt in de eerste groep die je mag aanpassen.
  if (schema.board && !groupOf(schema, props)) {
    const gp = schema.properties.find((p) => p.id === schema.board!.groupProperty);
    const open = gp?.options?.filter((o) => !perms.readOnlyGroups.has(o.id));
    // Liever geen archiefgroep: daar zou het nieuwe item meteen uit beeld zijn.
    const first = open?.find((o) => !o.archive) ?? open?.[0];
    if (gp && first) props[gp.id] = first.id;
  }
  await checkRelations(user, schema, props);
  Object.assign(props, completedPatch(schema, {}, props as Props, new Date().toISOString()));
  const idProps = schema.properties.filter((p) => p.type === "id");
  const insert = async (client: Pick<typeof db, "insert">, position: number | ReturnType<typeof sql>) => {
    const [r] = await client
      .insert(pages)
      .values({
        spaceId: access.space.id,
        parentId: databaseId,
        kind: "row",
        title: (input.title ?? "").slice(0, 300),
        props,
        createdBy: user.id,
        updatedBy: user.id,
        position,
      })
      .returning(rowColumns);
    return r;
  };
  // Eén INSERT zonder extra verbinding voor de positie. Alleen ID-kolommen vereisen
  // een slot op het bord en daarna een nieuwe momentopname voor unieke nummers.
  const row = !idProps.length
    ? await insert(db, sql`(SELECT coalesce(max(position), 0) + 1 FROM ${pages} WHERE parent_id = ${databaseId})`)
    : await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM ${pages} WHERE id = ${databaseId} FOR UPDATE`);
        const maxima = idProps.map(p => sql`max((props->>${p.id})::numeric)
          FILTER (WHERE kind = 'row' AND jsonb_typeof(props->${p.id}) = 'number')`);
        const [last] = await tx.execute<{ position: number; ids: (number | null)[] }>(sql`
          SELECT coalesce(max(position), 0) + 1 AS position, to_json(ARRAY[${sql.join(maxima, sql`, `)}]::int[]) AS ids
          FROM ${pages} WHERE parent_id = ${databaseId}`);
        idProps.forEach((p, i) => { props[p.id] = (last.ids[i] ?? 0) + 1; });
        return insert(tx, last.position);
      });
  if (!opts.quiet) {
    await (await import("./activity")).recordEvent(user, databaseId, row.id, "created", viaForm && !viaForm.lijst ? "formulier" : null);
    await notifyAssigned(user, row.id, databaseId, addedPeople(schema, {}, props), schema);
  }
  if (schema.board && !opts.quiet) {
    const ran = await fireItemEvent(user, databaseId, row.id, { kind: "created", before: null, after: { title: row.title, props: (row.props as Props | null) ?? {} }, ...(viaForm ? { viaForm: true } : {}) });
    // Een automatisering kan het nieuwe item al hebben aangepast (eigenaar, status, groep): geef de stand van nu terug.
    const now = ran && await rowState(row.id);
    if (now) return { ...toRow({ ...row, ...now }), props: withOneDeadline(schema, redactProps(now.props, perms)) };
  }
  const created = toRow(row);
  return { ...created, props: withOneDeadline(schema, redactProps(created.props, perms)) };
}

async function requireRow(user: CurrentUser, rowId: string) {
  const access = await requirePageLevel(user, rowId, can.edit);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Dit is geen item in een bord.");
  return access;
}

async function rowSchema(access: PageAccess) {
  const parent = access.ancestors.at(-1);
  return parent?.id === access.page.parentId && parent?.kind === "database" ? parseSchema(parent) : loadSchema(access.page.parentId!);
}

export async function updateRow(
  user: CurrentUser,
  rowId: string,
  patch: { title?: string; props?: Record<string, unknown> },
  /** `via`: voor het activiteitenlog, de naam van een automatisering of "terugzetten". */
  opts: { via?: string; expectedUpdatedAt?: string } = {},
) {
  const access = await requireRow(user, rowId);
  const schema = await rowSchema(access);
  // Samenvoegen in de database zelf, zodat twee mensen die tegelijk verschillende cellen van dezelfde rij aanpassen elkaars wijziging niet wissen.
  const patchProps = cleanProps(schema, patch.props ?? {});
  if (schema.board) {
    // Rechten op het bord zelf (niet op het item): een gedeeld item maakt je geen beheerder van het bord.
    const boardId = access.page.parentId!;
    const known = access.itemBoard?.id === boardId ? access.itemBoard : undefined;
    const level = known?.level ?? (await getPageAccess(user, boardId)).level;
    if (!can.read(level)) throw new AccessError();
    const perms = known?.perms ?? await itemPerms(user, boardId, schema, level);
    asAccessError(() => checkItemChange(schema, perms, patchProps, groupOf(schema, access.page.props as Props | null)));
  }
  // Een gedeelde notitie: de lijst (en dus wie meeleest) bepaalt alleen de eigenaar.
  if (!access.viaSpace && !(await (await import("./lijst-delen")).magLijstWijzigen(user, access.page.parentId!, schema, (access.page.props as Props | null) ?? {}, patchProps)))
    throw new AccessError(t("lijstDelen.alleenEigenaarVerplaatst"));
  await checkRelations(user, schema, patchProps);
  const hasPeople = schema.properties.some((p) => p.type === "person" && p.id in patchProps);
  // De stand van vóór de wijziging: al opgehaald in requireRow (scheelt een extra SELECT).
  const prior = { title: access.page.title, props: (access.page.props as Props | null) ?? {} };
  const before = prior.props;
  // Afgerond op (R55): bijhouden door de server, niet door wie aanpast.
  const completed = completedPatch(schema, before, { ...before, ...patchProps }, new Date().toISOString());
  const [updated] = await db
    .update(pages)
    .set({
      props: sql`coalesce(${pages.props}, '{}'::jsonb) || ${JSON.stringify({ ...patchProps, ...completed })}::jsonb`,
      ...(patch.title === undefined ? {} : { title: patch.title.slice(0, 300) }),
      updatedBy: user.id,
      updatedAt: new Date(),
    })
    .where(and(eq(pages.id, rowId), opts.expectedUpdatedAt
      ? and(isNull(pages.deletedAt), sql`date_trunc('milliseconds', ${pages.updatedAt}) = ${opts.expectedUpdatedAt}::timestamptz`)
      : undefined))
    .returning({ title: pages.title, props: pages.props });
  if (!updated) throw new AccessError(t("excel.gewijzigd"));
  const { changesOf } = await import("./activity-model");
  const changes = changesOf(schema, prior, { title: patch.title === undefined ? undefined : patch.title.slice(0, 300), props: patchProps });
  await (await import("./activity")).recordChanges(user, access.page.parentId!, rowId, changes, opts.via);
  if (hasPeople) await notifyAssigned(user, rowId, access.page.parentId!, addedPeople(schema, before, patchProps), schema);
  const changed = [...(patch.title === undefined ? [] : ["Naam"]), ...schema.properties.filter((p) => p.id in patchProps).map((p) => p.name)];
  if (changed.length) await (await import("./follows")).notifyFollowersOfChange(user, rowId, changed);
  if (schema.board && updated) {
    await fireItemEvent(user, access.page.parentId!, rowId, { kind: "updated", before: prior, after: { title: updated.title, props: (updated.props as Props | null) ?? {} } });
  }
}

/** Rij naar de prullenbak. Voor rijen volstaan bewerkrechten op de database. */
export async function deleteRow(user: CurrentUser, rowId: string) {
  const access = await requireRow(user, rowId);
  // Uit de lijst van een collega haal je alleen weg wat je er zelf in zette.
  if (!access.viaSpace && !(await (await import("./lijst-delen")).magNotitieWeg(user, access.page))) throw new AccessError(t("lijstDelen.alleenEigenWeg"));
  const schema = await rowSchema(access);
  const prior = schema.board ? { title: access.page.title, props: (access.page.props as Props | null) ?? {} } : null;
  // Met alles wat onder de rij hangt (subpagina's, inline databases), net als bij een gewone pagina.
  await trashTree(rowId, user.id);
  await (await import("./activity")).recordEvent(user, access.page.parentId!, rowId, "deleted");
  if (prior) await fireItemEvent(user, access.page.parentId!, rowId, { kind: "deleted", before: prior, after: prior });
}

/** Verwijderde rijen van een database (de bovenste, zonder wat eronder hing), om terug te zetten. */
export async function deletedRows(user: CurrentUser, databaseId: string) {
  const access = await getPageAccess(user, databaseId);
  const schema = parseSchema(access.page);
  const perms = await itemPerms(user, databaseId, schema, access.level);
  const rows = await db
    .select({ id: pages.id, title: pages.title, deletedAt: pages.deletedAt, props: visibilityProps(schema) })
    .from(pages)
    .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), sql`${pages.deletedAt} IS NOT NULL`))
    .orderBy(sql`${pages.deletedAt} DESC`)
    .limit(200);
  return rows.filter((r) => canSeeRow(schema, perms, r.props)).map(({ props: _p, ...r }) => r);
}

/** Rij terugzetten: bewerkrechten op de database volstaan, net als bij verwijderen. */
export async function restoreRow(user: CurrentUser, rowId: string) {
  const row = await db.query.pages.findFirst({ where: eq(pages.id, rowId), columns: { parentId: true, kind: true, deletedAt: true, props: true } });
  if (row?.kind !== "row" || !row.parentId) throw new AccessError("Dit is geen item in een bord.");
  const dbAccess = await requirePageLevel(user, row.parentId, can.edit).catch(async (e) => {
    // Je eigen toevoeging aan de lijst van een collega: wat je zelf weghaalde, mag je ook terugzetten.
    if (!(e instanceof AccessError)) throw e;
    const { page, level } = await getPageAccess(user, rowId);
    if (!can.edit(level) || page.createdBy !== user.id || page.deletedBy !== user.id) throw e;
    return null;
  });
  const schema = dbAccess ? parseSchema(dbAccess.page) : null;
  if (dbAccess && schema?.board) {
    const perms = await itemPerms(user, row.parentId, schema, dbAccess.level);
    const group = groupOf(schema, row.props as Props | null);
    if (group && perms.readOnlyGroups.has(group)) throw new AccessError("Je mag items in deze groep niet terugzetten.");
  }
  if (!row.deletedAt) return;
  await restoreTree(rowId, row.deletedAt);
  await (await import("./activity")).recordEvent(user, row.parentId, rowId, "restored");
}

export async function moveRow(user: CurrentUser, rowId: string, beforeRowId: string | null) {
  const access = await requireRow(user, rowId);
  // Bereken de tussenruimte in dezelfde opdracht als het verplaatsen. Bij
  // een verdwenen doel blijft de terugval de eerste positie van het bord.
  const others = sql`parent_id = ${access.page.parentId} AND kind = 'row' AND deleted_at IS NULL AND id <> ${rowId}`;
  const position = beforeRowId
    ? sql`coalesce((
        SELECT (coalesce(prev, position - 1) + position) / 2
        FROM (
          SELECT id, position, lag(position) OVER (ORDER BY position, created_at) AS prev
          FROM ${pages} WHERE ${others}
        ) AS siblings WHERE id::text = ${beforeRowId}
      ), (SELECT min(position) FROM ${pages} WHERE ${others}), 1)`
    : sql`(SELECT coalesce(max(position), 0) + 1 FROM ${pages} WHERE ${others})`;
  await db.update(pages).set({ position }).where(and(eq(pages.id, rowId), eq(pages.parentId, access.page.parentId!)));
}

/** Schema en waarden van één rij, voor de eigenschappen bovenaan een rijpagina. */
export async function getRowContext(user: CurrentUser, rowId: string) {
  const access = await getPageAccessCached(user, rowId);
  if (access.page.kind !== "row" || !access.page.parentId) return null;
  return (await loadRowContext(user, access, access.page.parentId)).ctx;
}

/** De volledige bordregels blijven op de server. Het paneel gebruikt ze opnieuw voor de subitems. */
async function loadRowContext(user: CurrentUser, access: PageAccess, dbId: string) {
  const rowId = access.page.id;
  const parentMeta = access.ancestors.at(-1)?.id === dbId ? access.ancestors.at(-1)! : null;
  const known = access.itemBoard?.id === dbId ? access.itemBoard : undefined;
  const [full, people, dbLevel] = await Promise.all([
    parentMeta ? Promise.resolve(parseSchema(parentMeta)) : loadSchema(dbId),
    import("./away").then((m) => m.activePeopleCached()),
    // Een losse rij kan gedeeld zijn zonder de database erboven (bijvoorbeeld een notitie uit iemands privélijst).
    // Dan geen rechten op de database: de rijpagina laadt gewoon, alleen zonder nieuwe keuzes en met de bordregels.
    known?.level ?? getPageAccessCached(user, dbId).then(
      (a) => a.level,
      (e) => {
        if (e instanceof AccessError) return "none" as const;
        throw e;
      },
    ),
  ]);
  const perms = known?.perms ?? await itemPerms(user, dbId, full, dbLevel);
  const rawProps = (access.page.props as Props | null) ?? {};
  // Een los item uit de lijst van een collega: niets over diens andere lijsten, labels en mappen.
  const ander = dbLevel === "none" && !full.board && access.space.kind === "private" ? voorGedeeldeNotitie(full, rawProps) : null;
  const schema = ander?.schema ?? redactSchema(full, perms);
  const redactedProps = withOneDeadline(schema, redactProps(rawProps, perms));
  const isSub = isSubitemRow(schema, redactedProps);

  // Relatievelden: alleen ophalen wat deze rij echt toont (een normaal item toont het verborgen veld Hoofditem niet).
  const visibleRelations = schema.properties.filter(
    (p) =>
      p.type === "relation" &&
      p.relation &&
      !(p.subitems && !(Array.isArray(redactedProps[p.id]) && (redactedProps[p.id] as unknown[]).length)) &&
      columnFits(p, isSub),
  );
  const selfRelations = visibleRelations.filter((p) => p.relation!.databaseId === dbId);
  const onlySubitemSelf = selfRelations.length > 0 && selfRelations.every((p) => p.subitems);
  const otherDbIds = new Set(visibleRelations.map((p) => p.relation!.databaseId).filter((id) => id !== dbId));

  const loadSelf = async (): Promise<RelatedDb | null> => {
    if (!selfRelations.length) return null;
    const parentTitle = parentMeta?.title ?? (await db.select({ title: pages.title }).from(pages).where(eq(pages.id, dbId)))[0]?.title ?? "";
    let selfRows: Row[];
    if (onlySubitemSelf || ander) {
      const linkedIds = [...new Set(selfRelations.flatMap((p) => (Array.isArray(redactedProps[p.id]) ? (redactedProps[p.id] as string[]) : [])))];
      const found = linkedIds.length
        ? await db.select(rowColumns).from(pages).where(and(inArray(pages.id, linkedIds), eq(pages.parentId, dbId), eq(pages.kind, "row"), isNull(pages.deletedAt)))
        : [];
      // Uit de lijst van een collega alleen de gekoppelde items die je zelf ook mag zien, niet hun titels.
      const levels = ander && found.length ? await batchPageAccess(user, found.map((f) => f.id)) : null;
      selfRows = redactRows(found.filter((f) => !levels || levels.has(f.id)).map(toRow), full, perms);
    } else {
      selfRows = redactRows((await rowsOf(dbId)).map(toRow), full, perms);
    }
    return { id: dbId, title: parentTitle, schema, rows: selfRows, canCreate: can.edit(dbLevel) };
  };

  const [related, self, time] = await Promise.all([
    getDatabaseRows(user, [...otherDbIds]),
    loadSelf(),
    schema.properties.some((p) => p.type === "timeTracking") ? import("./time-tracking").then((m) => m.timeTotals(user, [rowId])) : Promise.resolve({}),
  ]);
  if (self) related[dbId] = self;
  const ctx = {
    databaseId: dbId,
    schema,
    props: redactedProps,
    people,
    related,
    time,
    /** Bord: kolommen die je ziet maar niet mag aanpassen. */
    readOnly: [...perms.readOnlyColumns, ...(ander?.vast ?? [])],
    /** Nieuwe keuzes maken vanuit een cel: niet in een vergrendelde database, behalve met volledige toegang. */
    canCreateOptions: can.edit(dbLevel) && (!full.locked || can.manage(dbLevel)),
  };
  return { ctx, fullSchema: full, perms, vanCollega: Boolean(ander) };
}

/**
 * Het itempaneel (4.2): alles wat het paneel rechts nodig heeft in één keer. De velden zoals op de itempagina
 * (met dezelfde rechten), het bord en de groep, het hoofditem en de subitems.
 */
/** Bestaat deze rij nog (niet in de prullenbak)? */
export async function rowExists(databaseId: string, rowId: string): Promise<boolean> {
  const [r] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.id, rowId), eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt)));
  return Boolean(r);
}

/** Rijen die via een relatieveld naar een rij wijzen (subitems, subtaken). Controleert zelf geen rechten. */
export async function rowsLinkedTo(databaseId: string, propertyId: string, rowId: string): Promise<Row[]> {
  const rows = await db
    .select(rowColumns)
    .from(pages)
    .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt), sql`${pages.props} -> ${propertyId} @> ${JSON.stringify([rowId])}::jsonb`))
    .orderBy(asc(pages.position), asc(pages.createdAt));
  return rows.map(toRow);
}

export async function itemPanel(user: CurrentUser, rowId: string, tab?: "updates" | "document") {
  const access = await getPageAccessCached(user, rowId);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Dit is geen item.");
  // Eén rechtencontrole en één antwoord. Een mislukte nevenvraag mag de velden niet blokkeren.
  // Pas als de gebruiker de updates ziet, geeft de browser ze als gelezen door.
  const [item, subtasks, notes, updates, document] = await Promise.all([
    panelFields(user, access, access.page.parentId),
    import("./notes").then((m) => m.subtasksForPage(user, access)).catch(() => null),
    import("./backlinks").then((m) => m.backlinksForPage(user, access)).then((links) => links.filter((l) => l.via === "tekst")).catch(() => []),
    tab === "updates" ? import("./comments").then((m) => m.commentsForPage(user, access)).catch(() => null) : null,
    tab === "document" ? import("./docs").then((m) => m.noteForRow(access)).catch(() => null) : null,
  ]);
  return { ...item, subtasks, notes, updates, document: document && { ...document, userName: user.name, userId: user.id } };
}

async function panelFields(user: CurrentUser, access: PageAccess, dbId: string) {
  const rowId = access.page.id;
  const parentMeta = access.ancestors.at(-1)?.id === dbId ? access.ancestors.at(-1)! : null;
  const [{ ctx, fullSchema, perms, vanCollega }, reminder, boardTitle] = await Promise.all([
    loadRowContext(user, access, dbId),
    import("./reminders").then((m) => m.reminderOf(user.id, rowId)),
    parentMeta
      ? parentMeta.title
      : db.select({ title: pages.title }).from(pages).where(eq(pages.id, dbId)).then((r) => r[0]?.title ?? ""),
  ]);
  const schema = ctx.schema;
  const props = ctx.props;
  const groupProp = schema.board ? schema.properties.find((p) => p.id === schema.board!.groupProperty) : undefined;
  const group = groupProp?.options?.find((o) => o.id === props[groupProp.id]);
  const subProp = subitemProperty(schema, dbId);
  const parentId = subProp && Array.isArray(props[subProp.id]) ? ((props[subProp.id] as string[])[0] ?? null) : null;

  let parent: { id: string; title: string } | null = null;
  let subitems: { id: string; title: string; statusName: string | null; statusColor: string | null; statusGroup: StatusGroup | null }[] = [];
  if (subProp) {
    if (parentId) {
      const cachedParent = ctx.related[dbId]?.rows.find((r) => r.id === parentId);
      if (cachedParent) {
        parent = { id: cachedParent.id, title: cachedParent.title };
      } else if (!vanCollega) {
        const [pRow] = await db
          .select({ id: pages.id, title: pages.title, props: pages.props })
          .from(pages)
          .where(and(eq(pages.id, parentId), eq(pages.parentId, dbId), eq(pages.kind, "row"), isNull(pages.deletedAt)));
        if (pRow && canSeeRow(fullSchema, perms, pRow.props as Props | null)) parent = { id: pRow.id, title: pRow.title };
      }
    } else if (schema.board) {
      const subRows = await rowsLinkedTo(dbId, subProp.id, rowId);
      const subStatus = firstOfType(schemaForLevel(schema, true), "status");
      subitems = subRows
        .filter((r) => canSeeRow(fullSchema, perms, r.props))
        .map((r) => {
          const rProps = redactProps(r.props, perms);
          const o = subStatus?.options?.find((x) => x.id === rProps[subStatus.id]);
          return { id: r.id, title: r.title, statusName: o?.name ?? null, statusColor: o?.color ?? null, statusGroup: o?.group ?? null };
        });
    }
  }
  return {
    id: rowId,
    title: access.page.title,
    editable: can.edit(access.level) && !access.page.deletedAt,
    database: { id: dbId, title: boardTitle, isBoard: Boolean(schema.board) },
    group: group ? { name: group.name, color: group.color } : null,
    parent,
    subitems,
    ctx,
    /** Jouw persoonlijke herinnering op dit item (R8). */
    reminder,
  };
}
export type ItemPanelData = Awaited<ReturnType<typeof itemPanel>>;

// ---------------------------------------------------------------------------------------------
// Mijn taken (R35) en To Do (R36)
// ---------------------------------------------------------------------------------------------

export interface Task {
  waitingItems?: import("./task-impact").WaitingItem[];
  id: string;
  title: string;
  databaseId: string;
  databaseTitle: string;
  day: string | null;
  time: string | null;
  statusName: string | null;
  statusColor: string | null;
  listName: string | null;
  listColor: string | null;
  /**
   * Alleen als het erop staat (scheelt gegevens bij honderden regels): de lijst van een eigen to-do (optie-id), de
   * prioriteit (1 laag, 2 middel, 3 hoog), hoe hij herhaalt (RRULE) en jouw eigen herinnering (JJJJ-MM-DDTuu:mm).
   */
  listId?: string;
  priority?: import("./notes-model").Priority;
  repeat?: string;
  reminder?: string;
  own: boolean;
  /** own = je To Do of Kalender en taken; notes = een taak in je Notities; assigned = toegewezen op een bord of elders. */
  source: "own" | "notes" | "assigned";
  /** Mag je dit item aanpassen (bewerkrecht op de database, en de groep is niet vergrendeld voor jou)? */
  canEdit: boolean;
  /** Mijn werk: een to-do (eigen lijsten en Notities) of een item (bord of gedeelde database). */
  kind: "todo" | "item";
  /** Statusgroep van de status (todo, doing, done, closed), of leeg. */
  statusGroup: StatusGroup | null;
  /** Bord: de groep waar het item in staat. */
  groupName: string | null;
  /** Subitem: het hoofditem (als je dat mag zien). */
  parentId: string | null;
  parentTitle: string | null;
  /** Eigen to-do bij een item (1.50): dat item (als je het mag zien). */
  forItemId: string | null;
  forItemTitle: string | null;
  /** Alleen bij de toewijzingen voor Notities, voor de volgorde en tijdsaanduiding. */
  createdAt?: string;
  updatedAt?: string;
  /**
   * Alleen als het de afgelopen dagen bij jou kwam (ISO): het moment waarop de to-do of het item gemaakt werd, of waarop
   * iemand jou erbij zette. Voor "2 nieuw sinds gisteren" in Mijn werk.
   */
  addedAt?: string;
  /** Alleen bij afgerond werk (#55): wanneer het op klaar ging (ISO) en die dag in Nederlandse tijd (JJJJ-MM-DD). */
  finishedAt?: string;
  finishedDay?: string;
}

interface TaskOptions {
  onlyAssigned?: boolean;
  finishedSince?: Date;
  withImpact?: boolean;
  /** Voorselectie voor herinneringen, inclusief from en exclusief until. Een overzicht gebruikt altijd alle taken. */
  reminderWindow?: { from: string; until: string };
  /** Door de server al opgehaald voor dezelfde gebruiker binnen dit verzoek. */
  personal?: PersonalDatabases;
}

/**
 * Alle openstaande taken van deze gebruiker, zoals op het scherm Notities & taken: je To Do en Kalender en taken (van
 * vóór 1.28), de taken in je Notities, en rijen in andere databases en borden waar je bij een persoonsveld staat. Die
 * laatste horen er altijd bij: de instelling showAssigned gaat alleen over het scherm Notities & taken (#43).
 * "Open" = status niet in de groep Klaar, of in je Notities: Klaar niet aangevinkt.
 * Bron voor Mijn werk, herinneringen, de overzichtsmail en de MCP-tool my_tasks.
 */
export async function myTasks(user: CurrentUser, opts: TaskOptions = {}): Promise<Task[]> {
  const result = await loadTasks(user, { ...opts, includeOpen: !opts.finishedSince });
  return opts.finishedSince ? result.finished! : result.tasks;
}

/** Eén rechtencontrole, toewijzingslijst en set hoofditems voor beide delen van Mijn werk. */
export function myWorkOverview(user: CurrentUser, days = 14) {
  return loadTasks(user, { includeOpen: true, withImpact: true, finishedSince: finishedSince(days) });
}

async function loadTasks(user: CurrentUser, opts: TaskOptions & { includeOpen: boolean }): Promise<{ tasks: Task[]; finished: Task[] | null }> {
  const since = opts.finishedSince;
  const recent = since ? sql`r.updated_at >= ${since.toISOString()}::timestamptz` : sql`false`;
  const period = opts.includeOpen ? sql`true` : recent;
  const candidates = (rows: SQL) => {
    const order = sql`ORDER BY r.updated_at DESC`;
    if (!opts.reminderWindow) return sql`${rows} ${order}`;
    // Controleer pas na de toewijzingen de datums, anders kan PostgreSQL voor elke collega
    // alle items nalopen. Neem ook oude einddatums mee. Het zichtbare deadlineveld en de
    // exacte dag bepalen we verderop op dezelfde manier als voor Mijn werk.
    const range = JSON.stringify(opts.reminderWindow);
    return sql`WITH mine AS MATERIALIZED (${rows})
      SELECT * FROM mine r
      WHERE jsonb_path_exists(r.props, '$.*.start ? (@ >= $from && @ < $until)', ${range}::jsonb)
         OR jsonb_path_exists(r.props, '$.*.end ? (@ >= $from && @ < $until)', ${range}::jsonb)
      ${order}`;
  };
  const { personalDatabases } = await import("./personal");
  const { noteDoneProperty, noteDueProperty, noteIsTask, statusDueProperty, listKind, notePriorityProperty, noteRepeatProperty, parseRepeat, priorityOf, PRIORITY_PROPERTY_NAME } = await import("./notes-model");
  const { noteListProperty, notesViewOf } = await import("./db-model");
  const p = opts.personal ?? await personalDatabases(user);
  const ownIds = [p.todo, p.calendar].filter((x): x is string => Boolean(x));
  const personalIds = [...ownIds, ...(p.notes ? [p.notes] : [])];
  type TaskRow = { id: string; title: string; props: Props | null; db_id: string; db_title: string; db_schema: DbSchema; created_at: Date | string; updated_at: Date | string; for_item_id?: string | null };
  type RawTaskRow = Omit<TaskRow, "db_schema">;

  // Je eigen databases en de aan jou toegewezen items uit andere borden lopen parallel, elk via hun eigen index.
  const ownPromise: Promise<{ rows: RawTaskRow[]; parsedNotesSchema: DbSchema | null }> =
    !opts.onlyAssigned && personalIds.length
      ? (async () => {
          let notesFilter = sql`true`;
          let parsedNotesSchema: DbSchema | null = null;
          if (p.notes) {
            const [n] = await db.select({ dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, p.notes));
            const parsed = dbSchemaSchema.safeParse(n?.dbSchema);
            if (parsed.success) {
              parsedNotesSchema = parsed.data;
              const due = noteDueProperty(parsed.data);
              const done = noteDoneProperty(parsed.data);
              const listProp = noteListProperty(parsed.data, notesViewOf(parsed.data));
              const taskLists = (listProp?.options ?? []).filter((o) => listKind(o) === "task").map((o) => o.id);
              const isTask = sql.join(
                [
                  due ? sql`jsonb_typeof(r.props->${due.id}) = 'object'` : sql`false`,
                  done ? sql`jsonb_typeof(r.props->${done.id}) = 'boolean'` : sql`false`,
                  listProp && taskLists.length ? sql`r.props->>${listProp.id} IN (${sql.join(taskLists.map((x) => sql`${x}`), sql`, `)})` : sql`false`,
                ],
                sql` OR `,
              );
              const checked = done ? sql`coalesce(r.props->>${done.id}, '') = 'true'` : sql`false`;
              // Oude afgeronde notities niet ophalen, ook niet bij het gecombineerde overzicht.
              const state = opts.includeOpen ? sql`(NOT (${checked}) OR ${recent})` : checked;
              notesFilter = sql`(d.id <> ${p.notes} OR ((${isTask}) AND ${state}))`;
            }
          }
          const rows = await db.execute<RawTaskRow>(candidates(sql`
            SELECT r.id, r.title, r.props, d.id AS db_id, d.title AS db_title, r.updated_at, r.created_at, r.for_item_id
            FROM pages r
            JOIN pages d ON d.id = r.parent_id AND d.kind = 'database' AND d.deleted_at IS NULL AND d.archived_at IS NULL
            WHERE r.kind = 'row' AND r.deleted_at IS NULL
              AND r.parent_id IN (${sql.join(personalIds.map((x) => sql`${x}::uuid`), sql`, `)})
              AND ${notesFilter}
              AND ${period}`));
          return { rows: [...rows], parsedNotesSchema };
        })()
      : Promise.resolve({ rows: [], parsedNotesSchema: null });

  const inPersonal = personalIds.length ? sql`r.parent_id IN (${sql.join(personalIds.map((x) => sql`${x}::uuid`), sql`, `)})` : sql`false`;
  const assignedPromise: Promise<RawTaskRow[]> = db
      .execute<RawTaskRow>(candidates(sql`
        WITH RECURSIVE granted AS (
          SELECT g.page_id AS id FROM effective_page_grants g WHERE g.user_id = ${user.id}
          UNION
          SELECT c.id FROM pages c JOIN granted gr ON c.parent_id = gr.id
        )
        SELECT r.id, r.title, r.props, d.id AS db_id, d.title AS db_title, r.updated_at, r.created_at
        FROM ${rowAssignees} a
        JOIN pages r ON r.id = a.row_id AND r.kind = 'row' AND r.deleted_at IS NULL
        JOIN pages d ON d.id = r.parent_id AND d.kind = 'database' AND d.deleted_at IS NULL AND d.archived_at IS NULL
        JOIN spaces s ON s.id = r.space_id
        WHERE a.user_id = ${user.id}
          AND NOT ${inPersonal}
          AND ${period}
          AND (
            (s.kind = 'private' AND s.owner_id = ${user.id})
            OR EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = s.id AND m.user_id = ${user.id})
            OR r.id IN (SELECT id FROM granted)
          )`))
      .then((r) => [...r]);

  const [{ rows: own, parsedNotesSchema }, assigned] = await Promise.all([ownPromise, assignedPromise]);
  if (!own.length && !assigned.length) return { tasks: [], finished: [] };
  const dbIds = [...new Set([...own, ...assigned].map((r) => r.db_id))];
  const scopes = await databaseScopes(user, dbIds, { raw: true });
  const rows: TaskRow[] = [];
  for (const r of [...own, ...assigned]) {
    const scope = scopes.get(r.db_id);
    if (scope) rows.push({ ...r, db_schema: scope.schema });
  }

  // Per bord en niveau verschillen de zichtbare velden. Zoek ze één keer op
  // voor alle taken van deze gebruiker in dit verzoek.
  const columnsFor = (schema: DbSchema) => {
    const status = firstOfType(schema, "status");
    return {
      read: deadlineReader(schema),
      status,
      people: schema.properties.filter((x) => x.type === "person"),
      box: status ? null : noteDoneProperty(schema),
      date: statusDueProperty(schema),
      list: schema.properties.find((x) => x.type === "select" && x.name.trim().toLowerCase() !== PRIORITY_PROPERTY_NAME.toLowerCase()),
    };
  };
  const boardFields = (id: string, schema: DbSchema, perms: BoardPerms) => {
    const red = redactSchema(schema, perms);
    const top = schemaForLevel(red, false);
    const item = columnsFor(top);
    const groupProp = schema.board ? schema.properties.find((x) => x.id === schema.board!.groupProperty) : undefined;
    return {
      item,
      child: top === red ? item : columnsFor(schemaForLevel(red, true)),
      sub: subitemProperty(schema, id),
      groupProp,
      archived: new Set((groupProp?.options ?? []).filter((o) => o.archive).map((o) => o.id)),
      notes: id === p.notes ? noteFields(red, perms) : null,
      // Prioriteit en herhalen stel je zelf in op je eigen to-do's; op een bord horen ze bij het bord.
      extra: personalIds.includes(id) ? { priority: notePriorityProperty(red), repeat: noteRepeatProperty(red) } : null,
    };
  };
  const noteFields = (red: DbSchema, perms: BoardPerms) => {
    const schema = parsedNotesSchema && perms === NO_LIMITS ? parsedNotesSchema : dbSchemaSchema.safeParse(red).data;
    if (!schema) return null;
    return { done: noteDoneProperty(schema), date: noteDueProperty(schema), list: noteListProperty(schema, notesViewOf(schema)) };
  };
  const fields = new Map<string, ReturnType<typeof boardFields>>();
  for (const [id, { schema, perms }] of scopes) fields.set(id, boardFields(id, schema, perms));

  // Gearchiveerd (1.64): een item in een archiefgroep, of een subitem waarvan het hoofditem daar staat.
  const parentOfRow = new Map<string, string>();
  for (const r of rows) {
    const { sub, archived } = fields.get(r.db_id)!;
    if (!archived.size) continue;
    const ref = sub ? r.props?.[sub.id] : null;
    if (Array.isArray(ref) && typeof ref[0] === "string") parentOfRow.set(r.id, ref[0]);
  }
  // Vaak staat een hoofditem al in de toewijzingen. Hergebruik het binnen dit
  // verzoek, ook voor de titel. De zichtbaarheid van die titel toetsen we apart.
  type Parent = Pick<TaskRow, "title" | "db_id" | "props">;
  let parents: Map<string, Parent> | undefined;
  async function loadParents(ids: Iterable<string>) {
    parents ??= new Map(rows.map((r) => [r.id, r]));
    const missing = [...new Set(ids)].filter((id) => !parents!.has(id));
    if (missing.length) {
      const found = await db
        .select({ id: pages.id, title: pages.title, props: pages.props, parentId: pages.parentId })
        .from(pages)
        .where(and(inArray(pages.id, missing), isNull(pages.deletedAt)));
      for (const f of found) if (f.parentId) {
        parents.set(f.id, { db_id: f.parentId, title: f.title, props: f.props as Props | null });
      }
    }
    return parents;
  }
  const parentGroup = new Map<string, string | null>();
  if (parentOfRow.size) {
    const found = await loadParents(parentOfRow.values());
    for (const id of new Set(parentOfRow.values())) {
      const f = found.get(id);
      if (!f) continue;
      const scope = scopes.get(f.db_id);
      if (scope?.schema.board) parentGroup.set(id, groupOf(scope.schema, f.props) || null);
    }
  }
  const isArchivedRow = (r: TaskRow) => {
    const { archived } = fields.get(r.db_id)!;
    if (!archived.size) return false;
    const parent = parentOfRow.get(r.id);
    // Zoals op het bord: de groep van het hoofditem telt; zonder (bestaand) hoofditem de eigen groep.
    const group = (parent && parentGroup.get(parent)) || groupOf(r.db_schema!, r.props);
    return archived.has(group);
  };

  const tasks: Task[] = [];
  /** Afgerond werk: het veld dat klaar aangeeft, om het moment in het activiteitenlog te vinden. */
  const doneField = new Map<string, { id: string; isDone: (v: unknown) => boolean; updatedAt: Date | string | undefined }>();
  for (const r of rows) {
    const { perms, level } = scopes.get(r.db_id)!;
    if (!canSeeRow(r.db_schema, perms, r.props)) continue;
    // Een subitem kijkt naar de subitemkolommen (eigen status, eigenaar en deadline), een item naar de itemkolommen.
    const board = fields.get(r.db_id)!;
    const { sub, groupProp, notes, extra } = board;
    const { status, box, people, read, date: due, list: selection } = isSubitemRow(r.db_schema, r.props) ? board.child : board.item;
    const props = read(redactProps(r.props ?? {}, perms));
    const source: Task["source"] = r.db_id === p.notes ? "notes" : ownIds.includes(r.db_id) ? "own" : "assigned";
    let date: Property | undefined | null;
    let list: Property | undefined | null;
    if (source === "notes") {
      // Alleen taken: in een takenlijst, of met een deadline of het vinkje Klaar. Afgevinkt telt niet.
      if (!notes) continue;
      const { done } = notes;
      date = notes.date;
      list = notes.list;
      const opt = list?.options?.find((o) => o.id === props[list!.id]);
      if (done && props[done.id] === true) {
        if (!since) continue;
        doneField.set(r.id, { id: done.id, isDone: (v) => v === true, updatedAt: r.updated_at });
      } else if (!opts.includeOpen || !noteIsTask(opt, Boolean(date && props[date.id]), false)) continue;
    } else {
      if (source === "assigned" && !people.some(x => ((props[x.id] as string[] | null) ?? []).includes(user.id))) continue;
      if (isArchivedRow(r)) continue;
      const group = status ? statusGroupOf(status, props[status.id] ?? null) : null;
      // Geannuleerd is gesloten, maar hoort ook niet bij het afgeronde werk.
      if (group === "closed") continue;
      if (status && group === "done") {
        if (!since) continue;
        doneField.set(r.id, { id: status.id, isDone: (v) => statusGroupOf(status, (v ?? null) as Props[string]) === "done", updatedAt: r.updated_at });
      } else if (box && props[box.id] === true) {
        if (!since) continue;
        doneField.set(r.id, { id: box.id, isDone: (v) => v === true, updatedAt: r.updated_at });
      } else if (!opts.includeOpen) continue;
      date = due;
      list = selection;
    }
    if (since && doneField.has(r.id) && r.updated_at && new Date(r.updated_at) < since) continue;
    const dateValue = date ? (props[date.id] as DateValue | null) : null;
    const statusOpt = status?.options?.find((o) => o.id === props[status.id]);
    const listOpt = list?.options?.find((o) => o.id === props[list!.id]);
    const parentId = sub && Array.isArray(props[sub.id]) ? ((props[sub.id] as string[])[0] ?? null) : null;
    const priority = extra ? priorityOf(extra.priority, extra.priority && props[extra.priority.id]) : 0;
    const repeat = extra?.repeat ? props[extra.repeat.id] : null;
    tasks.push({
      id: r.id,
      ...(opts.onlyAssigned ? { createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString() } : {}),
      title: r.title,
      databaseId: r.db_id,
      databaseTitle: r.db_title,
      day: dayOf(dateValue),
      time: typeof dateValue?.start === "string" && dateValue.start.length === 16 ? dateValue.start.slice(11) : null,
      statusName: statusOpt?.name ?? null,
      statusColor: statusOpt?.color ?? null,
      listName: listOpt?.name ?? null,
      listColor: listOpt?.color ?? null,
      ...(extra && listOpt ? { listId: listOpt.id } : {}),
      ...(priority ? { priority } : {}),
      ...(typeof repeat === "string" && parseRepeat(repeat) ? { repeat } : {}),
      own: source !== "assigned",
      source,
      canEdit: can.edit(level) && !(perms.readOnlyGroups.size > 0 && r.db_schema?.board && perms.readOnlyGroups.has(groupOf(r.db_schema, r.props))),
      kind: source === "assigned" ? "item" : "todo",
      statusGroup: statusOpt?.group ?? null,
      groupName: groupProp?.options?.find((o) => o.id === r.props?.[groupProp.id])?.name ?? null,
      parentId,
      parentTitle: null,
      forItemId: source === "assigned" ? null : (r.for_item_id ?? null),
      forItemTitle: null,
    });
  }
  // Subitems: de naam van het hoofditem erbij, als je dat hoofditem mag zien (een afgeschermde groep blijft geheim).
  const parentIds = [...new Set(tasks.map((t) => t.parentId).filter((x): x is string => Boolean(x)))];
  if (parentIds.length) {
    const found = await loadParents(parentIds);
    const titleOf = new Map<string, string>();
    for (const id of parentIds) {
      const pr = found.get(id);
      if (!pr) continue;
      const scope = scopes.get(pr.db_id);
      if (!scope || !canSeeRow(scope.schema, scope.perms, pr.props)) continue;
      titleOf.set(id, pr.title);
    }
    for (const t of tasks) {
      if (!t.parentId) continue;
      if (titleOf.has(t.parentId)) t.parentTitle = titleOf.get(t.parentId) || "Naamloos";
      else t.parentId = null;
    }
  }
  // To-do's bij een item (1.50): de naam van het item erbij, als je het (nog) mag zien; anders geen koppeling tonen.
  const linked = tasks.filter((t) => t.forItemId);
  if (linked.length) {
    const titles = await (await import("./notes")).visibleItemTitles(user, linked.map((t) => t.forItemId!));
    for (const t of linked) {
      if (titles.has(t.forItemId!)) t.forItemTitle = titles.get(t.forItemId!)!;
      else t.forItemId = null;
    }
  }
  const open = since ? tasks.filter(t => !doneField.has(t.id)) : tasks;
  if (open.length && !opts.reminderWindow) {
    const added = await recentlyAdded(user.id, open, new Map(rows.map((r) => [r.id, r])));
    for (const t of open) if (added.has(t.id)) t.addedAt = added.get(t.id)!.toISOString();
  }
  // Jouw herinneringen erbij (R8); collega's zien ze niet.
  if (open.length && !opts.reminderWindow) {
    const reminders = await (await import("./reminders")).remindersFor(user.id, open.map((t) => t.id));
    for (const t of open) if (reminders[t.id]) t.reminder = reminders[t.id];
  }
  const done = since ? tasks.filter(t => doneField.has(t.id)) : [];
  const moments = since ? finishedMoments(done, doneField, since) : Promise.resolve([]);
  // Het overzicht blijft beschikbaar bij een fout in de geschiedenis. De losse API meldt de fout wel.
  const [finished] = await Promise.all([
    opts.includeOpen ? moments.catch(() => null) : moments,
    opts.withImpact && open.length ? import("./task-impact").then(m => m.addTaskImpact(open, scopes, assigned)) : undefined,
  ]);
  open.sort((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999") || (a.time ?? "").localeCompare(b.time ?? ""));
  return { tasks: open, finished };
}

/** Zo ver terug kijken we voor "nieuw": ruim genoeg voor gisteren, ook over een weekend heen. */
const RECENT_MS = 4 * 86_400_000;

/**
 * Wat er de afgelopen dagen bij jou kwam, met het moment: gemaakt, of op een bord aan jou toegewezen (uit het
 * activiteitenlog). Alleen items die pas gewijzigd zijn, hoeven we daarvoor op te zoeken; de rest is niet nieuw.
 */
async function recentlyAdded(userId: string, tasks: Task[], rows: ReadonlyMap<string, { created_at: Date | string; updated_at: Date | string }>): Promise<Map<string, Date>> {
  const from = new Date(Date.now() - RECENT_MS);
  const out = new Map<string, Date>();
  const lookup: string[] = [];
  for (const t of tasks) {
    const r = rows.get(t.id);
    if (!r) continue;
    const created = new Date(r.created_at);
    if (created >= from) out.set(t.id, created);
    if (t.kind === "item" && new Date(r.updated_at) >= from) lookup.push(t.id);
  }
  if (!lookup.length) return out;
  const me = JSON.stringify([userId]);
  const log = await db
    .select({ rowId: itemActivity.rowId, at: max(itemActivity.at) })
    .from(itemActivity)
    .where(and(
      inArray(itemActivity.rowId, lookup),
      eq(itemActivity.kind, "updated"),
      gte(itemActivity.at, from),
      sql`jsonb_typeof(${itemActivity.after}) = 'array' AND ${itemActivity.after} @> ${me}::jsonb`,
      sql`NOT (coalesce(${itemActivity.before}, '[]'::jsonb) @> ${me}::jsonb)`,
    ))
    .groupBy(itemActivity.rowId);
  for (const l of log) if (l.at) out.set(l.rowId, new Date(l.at));
  return out;
}

/**
 * Wanneer ging elk item op klaar (#55)? De laatste keer dat het veld naar klaar ging, uit het activiteitenlog; zonder
 * zo'n regel (meteen klaar aangemaakt, of van vóór het log) de laatste wijziging. Eerder dan `since`: valt af.
 * Nieuwste eerst.
 */
async function finishedMoments(tasks: Task[], fields: Map<string, { id: string; isDone: (v: unknown) => boolean; updatedAt: Date | string | undefined }>, since: Date): Promise<Task[]> {
  if (!tasks.length) return [];
  const { localParts } = await import("./automation-model");
  // Dezelfde status kan vaker terugkomen. Het laatste moment per waarde
  // volstaat. Ook een ouder moment telt mee om de terugval op updatedAt te
  // voorkomen als iemand later alleen de titel aanpast.
  const targets = tasks.map((t) => ({ id: t.id, field: fields.get(t.id)!.id }));
  const log = await db
    .select({ rowId: itemActivity.rowId, after: itemActivity.after, at: max(itemActivity.at) })
    .from(itemActivity)
    .innerJoin(sql`jsonb_to_recordset(${JSON.stringify(targets)}::jsonb) AS f(id uuid, field text)`,
      sql`${itemActivity.rowId} = f.id AND ${itemActivity.property} = f.field`)
    .where(eq(itemActivity.kind, "updated"))
    .groupBy(itemActivity.rowId, itemActivity.after);
  const moment = new Map<string, Date>();
  for (const e of log) {
    const f = fields.get(e.rowId);
    const previous = moment.get(e.rowId);
    if (!e.at || (previous && previous >= e.at) || !f?.isDone(e.after)) continue;
    moment.set(e.rowId, e.at);
  }
  const out: Task[] = [];
  for (const t of tasks) {
    const f = fields.get(t.id);
    const at = moment.get(t.id) ?? (f?.updatedAt ? new Date(f.updatedAt) : null);
    if (!at || at < since) continue;
    out.push({ ...t, finishedAt: at.toISOString(), finishedDay: localParts(at).day });
  }
  return out.sort((a, b) => b.finishedAt!.localeCompare(a.finishedAt!));
}

function finishedSince(days: number) {
  const n = Math.min(Math.max(Math.round(days), 1), 60);
  return new Date(Date.now() - n * 86_400_000);
}

/** Afgerond werk van de afgelopen `days` dagen (#55, Mijn werk), nieuwste eerst. */
export async function myFinishedWork(user: CurrentUser, days = 14): Promise<Task[]> {
  return myTasks(user, { finishedSince: finishedSince(days) });
}

/** Snel een taak erbij: in je To Do (als je die nog hebt) of in de eerste takenlijst van je Notities. */
export async function quickAddTodo(user: CurrentUser, title: string, day: string | null) {
  return (await import("./notes")).quickAddTask(user, title, day);
}

/** Afvinken, zoals op het scherm Notities & taken (status naar Klaar, of Klaar in je Notities; herhalen schuift door). */
export async function completeTask(user: CurrentUser, rowId: string, doneOption?: string) {
  return (await import("./notes")).completeNote(user, rowId, { doneOption });
}

/** Doorschuiven (R36): zet de datum op een andere dag, met behoud van de tijd. */
export async function rescheduleTask(user: CurrentUser, rowId: string, day: string) {
  return (await import("./notes")).rescheduleNote(user, rowId, day);
}

export { addDays };

// ---------------------------------------------------------------------------------------------
// Een nieuw account
// ---------------------------------------------------------------------------------------------

/**
 * Zet in de privé-ruimte van een nieuw account één ding klaar: Notities, met de lijsten To-do en Algemeen (besluit 39).
 * Verder niets: je begint in Mijn werk, en lijsten of een welkomstpagina van je team komen uit het startpakket
 * (src/lib/startpakket.ts). Gebeurt één keer; wie al Notities of een To Do heeft, houdt zijn werkplek zoals hij is.
 */
export async function provisionWorkspace(user: { id: string }) {
  const me = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { todoPageId: true, notesPageId: true } });
  if (me?.todoPageId || me?.notesPageId) return;
  const space = await db.query.spaces.findFirst({ where: and(eq(spaces.kind, "private"), eq(spaces.ownerId, user.id)) });
  if (!space) return;
  const notesId = await db.transaction(async (tx) => {
    const [notes] = await tx
      .insert(pages)
      .values({ spaceId: space.id, createdBy: user.id, updatedBy: user.id, title: "Notities", kind: "database", dbSchema: makeDbSchema("notities"), position: 0 })
      .returning({ id: pages.id });
    await tx.update(users).set({ notesPageId: notes.id }).where(eq(users.id, user.id));
    return notes.id;
  });
  await (await import("./nieuw-account")).paginaKlaargezet(user.id, notesId);
}

/** Databases waar een relatieveld naar mag wijzen: alles wat jij kunt lezen in je ruimtes en wat met je gedeeld is. */
export async function relationTargets(user: CurrentUser) {
  // Dezelfde drie groepen als in de zijbalk, zonder favorieten, pagina-inhoud
  // of losse items. Een expliciete deling binnen je eigen ruimte telt één keer.
  const rows = await db.execute<{ id: string; title: string; spaceName: string }>(sql`
    WITH targets AS (
      SELECT p.id, p.title, p.position, p.created_at, s.name,
        CASE WHEN s.kind = 'private' AND s.owner_id = ${user.id} THEN 0
             WHEN m.user_id IS NOT NULL THEN 1 ELSE 2 END AS section
      FROM pages p JOIN spaces s ON s.id = p.space_id
      LEFT JOIN space_members m ON m.space_id = s.id AND m.user_id = ${user.id}
      WHERE p.kind = 'database' AND p.deleted_at IS NULL AND s.deleted_at IS NULL AND (
        (s.kind = 'private' AND s.owner_id = ${user.id}) OR m.user_id IS NOT NULL
        OR p.id IN (SELECT page_id FROM effective_page_grants WHERE user_id = ${user.id})
      )
    )
    SELECT id, coalesce(nullif(title, ''), 'Naamloos bord') AS title,
      CASE section WHEN 0 THEN 'Privé' WHEN 1 THEN name ELSE 'Gedeeld met mij' END AS "spaceName"
    FROM targets
    ORDER BY section, CASE WHEN section = 1 THEN name WHEN section = 2 THEN title END,
      position, created_at
  `);
  return [...rows];
}

/** Schema en rechten binnen een database voor deze gebruiker (activiteitenlog en andere lezers). */
export async function databaseScope(user: CurrentUser, target: string | { rowId: string }) {
  if (typeof target !== "string") {
    const row = await getPageAccess(user, target.rowId);
    if (row.page.kind !== "row" || !row.page.parentId) throw new AccessError("Dit is geen item.");
    if (row.itemBoard?.id === row.page.parentId) {
      const { level, perms } = row.itemBoard;
      if (!can.read(level)) throw new AccessError();
      return { schema: await rowSchema(row), perms, level };
    }
    target = row.page.parentId;
  }
  const databaseId = target;
  const access = await getPageAccess(user, databaseId);
  const schema = parseSchema(access.page);
  const perms = await itemPerms(user, databaseId, schema, access.level);
  return { schema, perms, level: access.level };
}

/** Leesrechten en bordregels tegelijk voor alle betrokken borden. Alleen op de server
 * gebruiken en net als bij databaseScope altijd per rij en kolom de rechten toepassen.
 * Mijn werk leest ook oudere schema's en valideert zijn eigen Notities na het afschermen.
 * Actieve bronnen voor blokken en relaties krijgen hun titel uit de rechtencontrole. */
export async function databaseScopes(user: CurrentUser, ids: string[], opts: { raw?: boolean; activeOnly?: boolean } = {}) {
  const scopes = new Map<string, Awaited<ReturnType<typeof databaseScope>> & { title?: string }>();
  if (!ids.length || !user.active) return scopes;
  const [allowed, rules] = await Promise.all([
    batchDatabaseAccess(user, ids, opts.activeOnly),
    db
      .select({ pageId: boardRules.pageId, targetType: boardRules.targetType, targetId: boardRules.targetId, viewers: boardRules.viewers, editors: boardRules.editors })
      .from(boardRules)
      .where(inArray(boardRules.pageId, ids)),
  ]);
  const rulesByBoard = new Map<string, BoardRule[]>();
  for (const r of rules) {
    const list = rulesByBoard.get(r.pageId) ?? [];
    list.push({ targetType: r.targetType, targetId: r.targetId, viewers: r.viewers ?? null, editors: r.editors ?? null });
    rulesByBoard.set(r.pageId, list);
  }
  for (const [id, { dbSchema, level, title }] of allowed) {
    let schema = dbSchema as DbSchema;
    if (!opts.raw) {
      const parsed = dbSchemaSchema.safeParse(dbSchema);
      if (!parsed.success) continue;
      schema = parsed.data;
    }
    const rules = schema.board && rulesByBoard.get(id);
    const perms = rules?.length ? resolveBoardPerms(rules, user.id, can.manage(level)) : NO_LIMITS;
    scopes.set(id, { schema, perms, level, ...(title !== undefined && { title }) });
  }
  return scopes;
}
