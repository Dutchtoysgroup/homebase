import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { boardRules, pages, users } from "@/db/schema";
import { getSidebar, type CurrentUser } from "./access";
import { can, type Level } from "./permissions";
import { isBoard, resolveBoardPerms, type BoardRule } from "./board-model";
import { boardStats, type BoardStats } from "./board-list-model";
import type { DbSchema, Props } from "./db-model";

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
  const inSpaces = spaceLevel.size
    ? await db
        .select({ id: pages.id, title: pages.title, icon: pages.icon, parentId: pages.parentId, spaceId: pages.spaceId, schema: pages.dbSchema, updatedAt: pages.updatedAt, ownerId: sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})`, archivedAt: pages.archivedAt })
        .from(pages)
        .where(and(inArray(pages.spaceId, [...spaceLevel.keys()]), eq(pages.kind, "database"), isNull(pages.deletedAt), sql`(${pages.dbSchema} -> 'board') IS NOT NULL`))
    : [];
  const sharedLevel = new Map<string, Level>();
  let inShared: typeof inSpaces = [];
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
    const candidate = [...sharedLevel.keys()];
    inShared = candidate.length
      ? await db
          .select({ id: pages.id, title: pages.title, icon: pages.icon, parentId: pages.parentId, spaceId: pages.spaceId, schema: pages.dbSchema, updatedAt: pages.updatedAt, ownerId: sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})`, archivedAt: pages.archivedAt })
          .from(pages)
          .where(and(inArray(pages.id, candidate), eq(pages.kind, "database"), isNull(pages.deletedAt), sql`(${pages.dbSchema} -> 'board') IS NOT NULL`))
      : [];
  }
  const all = [...inSpaces, ...inShared.filter((b) => !spaceLevel.has(b.spaceId))].filter((b) => isBoard(b.schema));
  if (!all.length) return spacesOf(sb, spaceLevel, []);

  const ids = all.map((b) => b.id);
  const [rows, rules, parents, owners] = await Promise.all([
    db.select({ parentId: pages.parentId, props: pages.props }).from(pages).where(and(inArray(pages.parentId, ids), eq(pages.kind, "row"), isNull(pages.deletedAt))),
    db.select().from(boardRules).where(inArray(boardRules.pageId, ids)),
    db.select({ id: pages.id, title: pages.title, kind: pages.kind }).from(pages).where(inArray(pages.id, all.flatMap((b) => (b.parentId ? [b.parentId] : [])))),
    db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...new Set(all.map((b) => b.ownerId))])),
  ]);
  const ownerName = new Map(owners.map((o) => [o.id, o.name]));
  const favorites = new Set(sb.favorites.map((f) => f.id));
  const day = today();
  const summaries = all.map((b): BoardSummary & { spaceId: string; shared: boolean } => {
    const level = spaceLevel.get(b.spaceId) ?? sharedLevel.get(b.id) ?? "read";
    const own: BoardRule[] = rules.filter((r) => r.pageId === b.id).map((r) => ({ targetType: r.targetType, targetId: r.targetId, viewers: r.viewers ?? null, editors: r.editors ?? null }));
    const perms = resolveBoardPerms(own, user.id, can.manage(level));
    const parent = parents.find((p) => p.id === b.parentId);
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
      ...boardStats(b.schema as DbSchema, rows.filter((r) => r.parentId === b.id).map((r) => ({ props: r.props as Props | null })), perms, user.id, day),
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
