import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { boardRules, pages, users } from "@/db/schema";
import { getSidebar, type CurrentUser } from "./access";
import { can, type Level } from "./permissions";
import { isBoard, resolveBoardPerms, type BoardPerms, type BoardRule } from "./board-model";
import { type BoardStats } from "./board-list-model";
import { schemaForLevel, subitemProperty, type DbSchema } from "./db-model";
import { statusDueProperty } from "./notes-model";

/**
 * Het scherm Borden: alle borden waar je bij kunt, per ruimte (zoals workspaces in Monday), met per bord een paar
 * getallen. Borden staan niet meer in de paginaboom van de zijbalk; dit is de plek om ze te vinden.
 */

export interface BoardSummary extends BoardStats {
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
  if (!all.length) return spacesOf(sb, spaceLevel, []);

  const ids = all.map((b) => b.id);
  const parentIds = [...new Set(all.flatMap((b) => (b.parentId ? [b.parentId] : [])))];
  const ownerIds = [...new Set(all.map((b) => b.ownerId))];
  const [rules, parents, owners] = await Promise.all([
    db.select().from(boardRules).where(inArray(boardRules.pageId, ids)),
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

  // Tellers per bord direct in PostgreSQL uitrekenen (scheelt duizenden JSONB-rijen ophalen).
  const statsByBoard = new Map(
    await Promise.all(
      all.map(async (b) => {
        const level = spaceLevel.get(b.spaceId) ?? sharedLevel.get(b.id) ?? "read";
        const perms = resolveBoardPerms(rulesByBoard.get(b.id) ?? [], user.id, can.manage(level));
        return [b.id, await sqlBoardStats(b.id, b.schema as DbSchema, perms, user.id, day)] as const;
      }),
    ),
  );

  const summaries = all.map((b): BoardSummary & { spaceId: string; shared: boolean } => {
    const parent = b.parentId ? parentById.get(b.parentId) : undefined;
    return {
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
  return spacesOf(sb, spaceLevel, summaries);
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

/** Zelfde logica als boardStats (board-list-model.ts), maar als één aggregatie in PostgreSQL. */
async function sqlBoardStats(boardId: string, schema: DbSchema, perms: BoardPerms, me: string, day: string): Promise<BoardStats> {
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

  const notSubitem = subProp
    ? sql`NOT (jsonb_typeof(props -> ${subProp.id}) = 'array' AND jsonb_array_length(props -> ${subProp.id}) > 0)`
    : sql`true`;
  const notSkippedGroup =
    gp && skipGroups.size
      ? sql`(props ->> ${gp.id} IS NULL OR props ->> ${gp.id} NOT IN (${sql.join([...skipGroups].map((g) => sql`${g}`), sql`, `)}))`
      : sql`true`;
  const isOpen =
    status && finishedStatusIds.length
      ? sql`(props ->> ${status.id} IS NULL OR props ->> ${status.id} NOT IN (${sql.join(finishedStatusIds.map((s) => sql`${s}`), sql`, `)}))`
      : sql`true`;
  const isLate = due
    ? sql`(${isOpen} AND jsonb_typeof(props -> ${due.id}) = 'object' AND left(coalesce(props -> ${due.id} ->> 'start', ''), 10) <> '' AND left(props -> ${due.id} ->> 'start', 10) < ${day})`
    : sql`false`;
  const isMine = people.length
    ? sql`(${isOpen} AND (${sql.join(people.map((p) => sql`(jsonb_typeof(props -> ${p.id}) = 'array' AND (props -> ${p.id}) ? ${me})`), sql` OR `)}))`
    : sql`false`;

  const [row] = await db.execute<{ items: number; open: number; late: number; mine: number }>(sql`
    SELECT
      count(*)::int AS items,
      count(*) FILTER (WHERE ${isOpen})::int AS open,
      count(*) FILTER (WHERE ${isLate})::int AS late,
      count(*) FILTER (WHERE ${isMine})::int AS mine
    FROM app_homebase.pages
    WHERE parent_id = ${boardId}::uuid
      AND kind = 'row'
      AND deleted_at IS NULL
      AND ${notSubitem}
      AND ${notSkippedGroup}`);
  return {
    items: Number(row?.items ?? 0),
    open: Number(row?.open ?? 0),
    late: Number(row?.late ?? 0),
    mine: Number(row?.mine ?? 0),
  };
}
