import "server-only";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { boardRules, pages, users } from "@/db/schema";
import { getSidebar, type CurrentUser } from "./access";
import { can, type Level } from "./permissions";
import { isBoard, resolveBoardPerms, type BoardPerms, type BoardRule } from "./board-model";
import { type BoardStats } from "./board-list-model";
import { isDeadlineColumn, schemaForLevel, subitemProperty, type DbSchema } from "./db-model";
import { statusDueProperty } from "./notes-model";
import { dashboardOf, sumStats } from "./dashboard-model";

/**
 * Het scherm Borden: alle borden waar je bij kunt, per ruimte (zoals workspaces in Monday), met per bord een paar
 * getallen. Borden staan niet meer in de paginaboom van de zijbalk; dit is de plek om ze te vinden.
 */

export interface BoardSummary extends BoardStats {
  /** Een bord, of een dashboard (1.59): een pagina die borden verbindt, met hun opgetelde getallen. */
  kind: "board" | "dashboard";
  /** Alleen bij een dashboard: de verbonden borden die jij kunt zien. */
  connected?: { id: string; title: string }[];
  id: string;
  title: string;
  icon: string | null;
  /** De pagina waar het bord op staat, als het niet los in de ruimte staat. */
  parentTitle: string | null;
  updatedAt: string;
  favorite: boolean;
  /** R40: de eigenaar (standaard de maker). */
  ownerId: string;
  ownerName: string;
  /** R40: gearchiveerd op (staat dan onder Gearchiveerd). */
  archivedAt: string | null;
}

export interface BoardSpace {
  id: string | null;
  name: string;
  icon: string | null;
  kind: "private" | "team" | "shared";
  /** Mag je hier een nieuw bord maken? */
  canCreate: boolean;
  boards: BoardSummary[];
}

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });

async function boardScope(user: CurrentUser) {
  const sb = await getSidebar(user);
  const spaceLevel = new Map<string, Level>();
  if (sb.privateSpace) spaceLevel.set(sb.privateSpace.space.id, "full");
  for (const t of sb.teamSpaces) spaceLevel.set(t.space.id, t.level);
  const sharedRoots = sb.sharedWithMe.map((p) => ({ id: p.id, level: p.level as Level }));

  // Borden in je ruimtes, en borden in (of onder) pagina's die met je gedeeld zijn.
  const sharedLevel = new Map<string, Level>();
  if (sharedRoots.length) {
    const ids = sharedRoots.map((r) => r.id);
    const rows = await db.execute<{ id: string; root: string }>(sql`
      WITH RECURSIVE t(id, root) AS (
        SELECT id, id FROM app_homebase.pages WHERE id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) AND deleted_at IS NULL
        UNION ALL
        SELECT p.id, t.root FROM app_homebase.pages p JOIN t ON p.parent_id = t.id WHERE p.kind <> 'row' AND p.deleted_at IS NULL
      ) SELECT id, root FROM t`);
    const levelOf = new Map(sharedRoots.map((r) => [r.id, r.level]));
    for (const r of rows) sharedLevel.set(r.id, levelOf.get(r.root) ?? "read");
  }

  const boardFilter = and(
    or(inArray(pages.spaceId, [...spaceLevel.keys()]), inArray(pages.id, [...sharedLevel.keys()])),
    isNull(pages.deletedAt),
    or(
      and(eq(pages.kind, "database"), sql`(${pages.dbSchema} -> 'board') IS NOT NULL`),
      and(eq(pages.kind, "page"), sql`${pages.content} ? 'dashboard'`),
    ),
  );
  return { sb, spaceLevel, sharedLevel, boardFilter };
}

/** Keuzelijsten gebruiken geen itemtellingen, bordregels, volledige schema's of dashboardinhoud. */
export async function listBoardChoices(user: CurrentUser, boardId?: string) {
  const { sb, spaceLevel, boardFilter } = await boardScope(user);
  const favorites = new Set(sb.favorites.map(f => f.id));
  const rows = await db.select({
    id: pages.id, title: pages.title, kind: pages.kind, spaceId: pages.spaceId,
    updatedAt: pages.updatedAt, archivedAt: pages.archivedAt, archivedBy: pages.archivedBy,
    ownerId: sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})`,
  }).from(pages).where(and(
    boardFilter,
    boardId ? eq(pages.id, boardId) : undefined,
    // Hetzelfde criterium als isBoard, ook bij oude of onvolledige schema's.
    or(eq(pages.kind, "page"), sql`jsonb_typeof(${pages.dbSchema} #> '{board,groupProperty}') = 'string'`),
  )).orderBy(sql`${pages.kind} = 'page'`);
  return spacesOf(sb, rows.map(b => ({
    id: b.id, title: b.title || "Naamloos", ownerId: b.ownerId, favorite: favorites.has(b.id),
    kind: b.kind === "database" ? "board" as const : "dashboard" as const,
    updatedAt: b.updatedAt.toISOString(),
    archivedAt: b.kind === "database" && b.archivedAt ? b.archivedAt.toISOString() : null,
    archivedBy: b.archivedBy,
    spaceId: b.spaceId, shared: !spaceLevel.has(b.spaceId),
  })));
}

export async function listBoards(user: CurrentUser): Promise<BoardSpace[]> {
  const { sb, spaceLevel, sharedLevel, boardFilter } = await boardScope(user);
  const entries = await boardPages(boardFilter);
  const all = entries.filter((b) => b.kind === "database" && isBoard(b.schema));
  const dashboards = entries.filter((b) => b.kind === "page");
  // Alleen kijkrechten kunnen een telling veranderen, en alleen zonder volledig bordbeheer.
  const manages = (b: (typeof all)[number]) => can.manage(spaceLevel.get(b.spaceId) ?? sharedLevel.get(b.id) ?? "read");
  const ids = all.filter((b) => !manages(b)).map((b) => b.id);
  const rules = ids.length ? await db.select({
    pageId: boardRules.pageId, targetType: boardRules.targetType, targetId: boardRules.targetId, viewers: boardRules.viewers,
  }).from(boardRules).where(and(inArray(boardRules.pageId, ids), isNotNull(boardRules.viewers))) : [];
  const rulesByBoard = new Map<string, BoardRule[]>();
  for (const r of rules) {
    let list = rulesByBoard.get(r.pageId);
    if (!list) rulesByBoard.set(r.pageId, (list = []));
    list.push({ targetType: r.targetType, targetId: r.targetId, viewers: r.viewers ?? null, editors: null });
  }
  const favorites = new Set(sb.favorites.map((f) => f.id));
  const day = today();

  // Eén query voor alle borden. De zichtbare kolommen en groepen blijven per bord en gebruiker bepaald.
  const statsByBoard = !all.length ? new Map<string, BoardStats>() : await boardTotals(all.map((b) => {
    const perms = resolveBoardPerms(rulesByBoard.get(b.id) ?? [], user.id, manages(b));
    return statsConfig(b.id, b.schema as DbSchema, perms);
  }), user.id, day);

  const summary = (b: (typeof entries)[number]) => ({
    id: b.id,
    title: b.title || "Naamloos",
    icon: b.icon,
    parentTitle: b.parentTitle,
    updatedAt: b.updatedAt.toISOString(),
    favorite: favorites.has(b.id),
    ownerId: b.ownerId,
    ownerName: b.ownerName ?? "Onbekend",
    spaceId: b.spaceId,
    shared: !spaceLevel.has(b.spaceId),
  });
  const summaries = all.map((b) => ({
    ...summary(b),
    kind: "board" as const,
    archivedAt: b.archivedAt ? b.archivedAt.toISOString() : null,
    ...(statsByBoard.get(b.id) ?? { items: 0, open: 0, late: 0, mine: 0 }),
  }));
  // Dashboards: de getallen van hun verbonden borden opgeteld, alleen borden die jij kunt zien (en niet gearchiveerd).
  const visible = new Map(summaries.filter((b) => !b.archivedAt).map((b) => [b.id, b]));
  const dashboardSummaries = dashboards.map((d) => {
    const connected = (dashboardOf({ dashboard: d.dashboard })?.boards ?? []).flatMap((id) => (visible.has(id) ? [visible.get(id)!] : []));
    return {
      ...summary(d),
      kind: "dashboard" as const,
      connected: connected.map((b) => ({ id: b.id, title: b.title })),
      archivedAt: null,
      ...sumStats(connected),
    };
  });
  return spacesOf(sb, [...summaries, ...dashboardSummaries]);
}

async function boardPages(visible: Awaited<ReturnType<typeof boardScope>>["boardFilter"]) {
  const parent = alias(pages, "parent");
  const ownerId = sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})`;
  return db.select({
    id: pages.id, title: pages.title, icon: pages.icon, kind: pages.kind, spaceId: pages.spaceId,
    schema: pages.dbSchema, dashboard: sql<unknown>`${pages.content} -> 'dashboard'`,
    updatedAt: pages.updatedAt, archivedAt: pages.archivedAt, ownerId, ownerName: users.name,
    parentTitle: sql<string | null>`case when ${parent.kind} <> 'row' then coalesce(nullif(${parent.title}, ''), 'Naamloos') end`,
  }).from(pages)
    .leftJoin(users, eq(users.id, ownerId))
    .leftJoin(parent, eq(parent.id, pages.parentId))
    .where(visible);
}

function spacesOf<T extends { spaceId: string; shared: boolean; title: string }>(
  sb: Awaited<ReturnType<typeof getSidebar>>, list: T[],
) {
  type Entry = Omit<T, "spaceId" | "shared">;
  const bySpace = new Map<string | null, Entry[]>();
  for (const { spaceId, shared, ...b } of list) {
    const key = shared ? null : spaceId;
    const boards = bySpace.get(key);
    if (boards) boards.push(b);
    else bySpace.set(key, [b]);
  }
  const sorted = (id: string | null) => (bySpace.get(id) ?? []).sort((a, b) => a.title.localeCompare(b.title, "nl"));
  const out: (Omit<BoardSpace, "boards"> & { boards: Entry[] })[] = [];
  // Eerst de gedeelde ruimtes van je team (daar staan de meeste borden), dan privé, dan wat met je gedeeld is.
  for (const t of sb.teamSpaces) {
    out.push({ id: t.space.id, name: t.space.name, icon: t.space.icon ?? null, kind: "team", canCreate: can.edit(t.level), boards: sorted(t.space.id) });
  }
  if (sb.privateSpace) out.push({ id: sb.privateSpace.space.id, name: "Privé", icon: null, kind: "private", canCreate: true, boards: sorted(sb.privateSpace.space.id) });
  const shared = sorted(null);
  if (shared.length) out.push({ id: null, name: "Gedeeld met mij", icon: null, kind: "shared", canCreate: false, boards: shared });
  return out;
}

function statsConfig(boardId: string, schema: DbSchema, perms: BoardPerms) {
  const visible = schemaForLevel(schema, false);
  const top = { ...visible, properties: visible.properties.filter((p) => !perms.hiddenColumns.has(p.id)) };
  const gp = schema.board ? schema.properties.find((p) => p.id === schema.board!.groupProperty) : undefined;
  const subProp = subitemProperty(schema, boardId);
  const skipGroups = new Set<string>([
    ...perms.hiddenGroups,
    ...(gp?.options ?? []).filter((o) => o.archive).map((o) => o.id),
  ]);
  const status = top.properties.find((p) => p.type === "status");
  const finishedStatusIds = (status?.options ?? [])
    .filter((o) => o.group === "done" || o.group === "closed")
    .map((o) => o.id);
  const due = statusDueProperty(top);
  const people = top.properties.filter((p) => p.type === "person");

  return {
    id: boardId,
    sub: subProp?.id,
    grp: gp?.id,
    skipped: [...skipGroups],
    status: status?.id,
    finished: finishedStatusIds,
    due: due?.id,
    due_one: Boolean(due && isDeadlineColumn(due)),
    people: people.map((p) => p.id),
  };
}

/** Zelfde telling als boardStats (board-list-model.ts). Ook een hoofditem zonder ingevuld relatieveld telt mee. */
async function boardTotals(config: ReturnType<typeof statsConfig>[], me: string, day: string) {
  const rows = await db.execute<{ id: string; items: number; open: number; late: number; mine: number }>(sql`
    WITH config AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(config)}::jsonb) AS c(
        id uuid, sub text, grp text, skipped text[], status text, finished text[], due text, due_one boolean, people text[]
      )
    ), items AS (
      SELECT c.id, p.props, c.people,
        (p.props ->> c.status = ANY(c.finished)) IS NOT TRUE AS is_open,
        left(COALESCE(CASE WHEN c.due_one THEN p.props -> c.due ->> 'end' END, p.props -> c.due ->> 'start'), 10) AS deadline
      FROM config c JOIN app_homebase.pages p ON p.parent_id = c.id
      WHERE p.kind = 'row' AND p.deleted_at IS NULL
        AND (p.props ->> c.grp = ANY(c.skipped)) IS NOT TRUE
        AND (jsonb_typeof(p.props -> c.sub) = 'array' AND p.props -> c.sub <> '[]'::jsonb) IS NOT TRUE
    )
    SELECT id, count(*)::int AS items,
      count(*) FILTER (WHERE is_open)::int AS open,
      count(*) FILTER (WHERE is_open AND deadline <> '' AND deadline < ${day})::int AS late,
      count(*) FILTER (WHERE is_open AND EXISTS (
        SELECT 1 FROM unnest(people) AS person(col)
        WHERE jsonb_typeof(props -> col) = 'array' AND (props -> col) ? ${me}
      ))::int AS mine
    FROM items GROUP BY id`);
  return new Map(rows.map(({ id, ...stats }) => [id, stats]));
}
