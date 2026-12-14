import "server-only";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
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

export async function listBoards(user: CurrentUser): Promise<BoardSpace[]> {
  const sb = await getSidebar(user);
  const spaceLevel = new Map<string, Level>();
  if (sb.privateSpace) spaceLevel.set(sb.privateSpace.space.id, "full");
  for (const t of sb.teamSpaces) spaceLevel.set(t.space.id, t.level);
  const sharedRoots = sb.sharedWithMe.map((p) => ({ id: p.id, level: p.level as Level }));

  // Borden in je ruimtes, en borden in (of onder) pagina's die met je gedeeld zijn.
  const sharedLevel = new Map<string, Level>();
  const [inSpaces, inShared] = await Promise.all([
    spaceLevel.size
      ? db
          .select({ id: pages.id, title: pages.title, icon: pages.icon, parentId: pages.parentId, spaceId: pages.spaceId, schema: pages.dbSchema, updatedAt: pages.updatedAt, ownerId: sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})`, archivedAt: pages.archivedAt })
          .from(pages)
          .where(and(inArray(pages.spaceId, [...spaceLevel.keys()]), eq(pages.kind, "database"), isNull(pages.deletedAt), sql`(${pages.dbSchema} -> 'board') IS NOT NULL`))
      : Promise.resolve([]),
    sharedRoots.length
      ? (async () => {
          const ids = sharedRoots.map((r) => r.id);
          const rows = await db.execute<{ id: string; root: string }>(sql`
            WITH RECURSIVE t(id, root) AS (
              SELECT id, id FROM app_homebase.pages WHERE id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) AND deleted_at IS NULL
              UNION ALL
              SELECT p.id, t.root FROM app_homebase.pages p JOIN t ON p.parent_id = t.id WHERE p.kind <> 'row' AND p.deleted_at IS NULL
            ) SELECT id, root FROM t`);
          const levelOf = new Map(sharedRoots.map((r) => [r.id, r.level]));
          for (const r of rows) sharedLevel.set(r.id, levelOf.get(r.root) ?? "read");
          const candidate = [...sharedLevel.keys()];
          return candidate.length
            ? db
                .select({ id: pages.id, title: pages.title, icon: pages.icon, parentId: pages.parentId, spaceId: pages.spaceId, schema: pages.dbSchema, updatedAt: pages.updatedAt, ownerId: sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})`, archivedAt: pages.archivedAt })
                .from(pages)
                .where(and(inArray(pages.id, candidate), eq(pages.kind, "database"), isNull(pages.deletedAt), sql`(${pages.dbSchema} -> 'board') IS NOT NULL`))
            : [];
        })()
      : Promise.resolve([]),
  ]);
  const all = [...inSpaces, ...inShared.filter((b) => !spaceLevel.has(b.spaceId))].filter((b) => isBoard(b.schema));
  const dashboards = await dashboardPages([...spaceLevel.keys()], [...sharedLevel.keys()]);
  if (!all.length && !dashboards.length) return spacesOf(sb, spaceLevel, []);

  const ids = all.map((b) => b.id);
  const parentIds = [...new Set([...all, ...dashboards].flatMap((b) => (b.parentId ? [b.parentId] : [])))];
  const ownerIds = [...new Set([...all, ...dashboards].map((b) => b.ownerId))];
  const [rules, parents, owners] = await Promise.all([
    ids.length ? db.select().from(boardRules).where(inArray(boardRules.pageId, ids)) : Promise.resolve([]),
    parentIds.length ? db.select({ id: pages.id, title: pages.title, kind: pages.kind }).from(pages).where(inArray(pages.id, parentIds)) : Promise.resolve([]),
    ownerIds.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ownerIds)) : Promise.resolve([]),
  ]);
  const rulesByBoard = new Map<string, BoardRule[]>();
  for (const r of rules) {
    let list = rulesByBoard.get(r.pageId);
    if (!list) rulesByBoard.set(r.pageId, (list = []));
    list.push({ targetType: r.targetType, targetId: r.targetId, viewers: r.viewers ?? null, editors: r.editors ?? null });
  }
  const parentById = new Map(parents.map((p) => [p.id, p]));
  const ownerName = new Map(owners.map((o) => [o.id, o.name]));
  const favorites = new Set(sb.favorites.map((f) => f.id));
  const day = today();

  // Eén query voor alle borden. De zichtbare kolommen en groepen blijven per bord en gebruiker bepaald.
  const statsByBoard = !all.length ? new Map<string, BoardStats>() : await boardTotals(all.map((b) => {
    const level = spaceLevel.get(b.spaceId) ?? sharedLevel.get(b.id) ?? "read";
    const perms = resolveBoardPerms(rulesByBoard.get(b.id) ?? [], user.id, can.manage(level));
    return statsConfig(b.id, b.schema as DbSchema, perms);
  }), user.id, day);

  const summaries = all.map((b): BoardSummary & { spaceId: string; shared: boolean } => {
    const parent = b.parentId ? parentById.get(b.parentId) : undefined;
    return {
      kind: "board",
      id: b.id,
      title: b.title || "Naamloos",
      icon: b.icon,
      parentTitle: parent && parent.kind !== "row" ? parent.title || "Naamloos" : null,
      updatedAt: b.updatedAt.toISOString(),
      favorite: favorites.has(b.id),
      ownerId: b.ownerId,
      ownerName: ownerName.get(b.ownerId) ?? "Onbekend",
      archivedAt: b.archivedAt ? b.archivedAt.toISOString() : null,
      spaceId: b.spaceId,
      shared: !spaceLevel.has(b.spaceId),
      ...(statsByBoard.get(b.id) ?? { items: 0, open: 0, late: 0, mine: 0 }),
    };
  });
  // Dashboards: de getallen van hun verbonden borden opgeteld, alleen borden die jij kunt zien (en niet gearchiveerd).
  const visible = new Map(summaries.filter((b) => !b.archivedAt).map((b) => [b.id, b]));
  const dashboardSummaries = dashboards.map((d): BoardSummary & { spaceId: string; shared: boolean } => {
    const parent = d.parentId ? parentById.get(d.parentId) : undefined;
    const connected = dashboardOf(d.content)!.boards.flatMap((id) => (visible.has(id) ? [visible.get(id)!] : []));
    return {
      kind: "dashboard",
      connected: connected.map((b) => ({ id: b.id, title: b.title })),
      id: d.id,
      title: d.title || "Naamloos",
      icon: d.icon,
      parentTitle: parent && parent.kind !== "row" ? parent.title || "Naamloos" : null,
      updatedAt: d.updatedAt.toISOString(),
      favorite: favorites.has(d.id),
      ownerId: d.ownerId,
      ownerName: ownerName.get(d.ownerId) ?? "Onbekend",
      archivedAt: null,
      spaceId: d.spaceId,
      shared: !spaceLevel.has(d.spaceId),
      ...sumStats(connected),
    };
  });
  return spacesOf(sb, spaceLevel, [...summaries, ...dashboardSummaries]);
}

/** De dashboards in je ruimtes en in wat met je gedeeld is. */
async function dashboardPages(spaceIds: string[], sharedIds: string[]) {
  const where = [
    ...(spaceIds.length ? [inArray(pages.spaceId, spaceIds)] : []),
    ...(sharedIds.length ? [inArray(pages.id, sharedIds)] : []),
  ];
  if (!where.length) return [];
  return db
    .select({ id: pages.id, title: pages.title, icon: pages.icon, parentId: pages.parentId, spaceId: pages.spaceId, content: pages.content, updatedAt: pages.updatedAt, ownerId: sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})` })
    .from(pages)
    .where(and(or(...where), eq(pages.kind, "page"), isNull(pages.deletedAt), sql`${pages.content} ? 'dashboard'`));
}

function spacesOf(sb: Awaited<ReturnType<typeof getSidebar>>, spaceLevel: Map<string, Level>, list: (BoardSummary & { spaceId: string; shared: boolean })[]): BoardSpace[] {
  const strip = ({ spaceId: _s, shared: _h, ...b }: BoardSummary & { spaceId: string; shared: boolean }): BoardSummary => b;
  const byTitle = (a: BoardSummary, b: BoardSummary) => a.title.localeCompare(b.title, "nl");
  const out: BoardSpace[] = [];
  // Eerst de gedeelde ruimtes van je team (daar staan de meeste borden), dan privé, dan wat met je gedeeld is.
  for (const t of sb.teamSpaces) {
    out.push({ id: t.space.id, name: t.space.name, icon: t.space.icon ?? null, kind: "team", canCreate: can.edit(t.level), boards: list.filter((b) => b.spaceId === t.space.id).map(strip).sort(byTitle) });
  }
  if (sb.privateSpace) out.push({ id: sb.privateSpace.space.id, name: "Privé", icon: null, kind: "private", canCreate: true, boards: list.filter((b) => b.spaceId === sb.privateSpace!.space.id).map(strip).sort(byTitle) });
  const shared = list.filter((b) => b.shared).map(strip).sort(byTitle);
  if (shared.length) out.push({ id: null, name: "Gedeeld met mij", icon: null, kind: "shared", canCreate: false, boards: shared });
  void spaceLevel;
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
