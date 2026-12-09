import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, pageTeamGrants } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { isBoard } from "./board-model";
import { chartSource } from "./charts";
import { dayKey } from "./db-model";
import { getSharedSpace } from "./spaces";
import { recentBoardUpdates } from "./work";
import { battery, deadlinesThisWeek, workItems, workload, type WorkItem, type WorkSource } from "./work-blocks";

/**
 * Teamoverzicht (V3): hoe het werk van een team ervoor staat, alleen over gedeelde borden. Dat zijn de borden in het
 * team zelf en de borden die met het team gedeeld zijn (ook als ze in iemands privé-ruimte staan: dan heeft de eigenaar
 * ze zelf gedeeld). Alles wordt uitgerekend met de rechten van wie kijkt: verborgen kolommen en groepen tellen niet mee,
 * en wat niet gedeeld is, bestaat hier niet. Er is geen meting van gebruik per persoon; alleen open werk.
 */

/** Hoeveel borden het overzicht hoogstens doorrekent (de rest staat er wel bij, zonder getallen). */
export const MAX_TEAM_BOARDS = 40;
const LIST_LIMIT = 15;

export interface TeamOverview {
  team: { id: string; name: string; icon: string | null };
  boards: { id: string; title: string; total: number; open: number; late: number; done: number; shared: boolean }[];
  /** Borden die er niet bij konden (meer dan MAX_TEAM_BOARDS). */
  notCounted: number;
  workload: { id: string; name: string; open: number; late: number; week: number }[];
  overdue: TeamItem[];
  week: TeamItem[];
  /** Hoeveel deadlines er deze week nog zijn (de lijst toont er hoogstens 15). */
  weekCount: number;
  updates: Awaited<ReturnType<typeof recentBoardUpdates>>;
}

export interface TeamItem {
  rowId: string;
  title: string;
  board: string;
  parent: string | null;
  due: string | null;
  people: string[];
}

/** De gedeelde borden van een team: in het team, en met het team gedeeld (ook onder een gedeelde pagina). */
export async function teamBoardIds(spaceId: string): Promise<{ id: string; shared: boolean }[]> {
  const notArchived = and(eq(pages.kind, "database"), isNull(pages.deletedAt), isNull(pages.archivedAt), sql`(${pages.dbSchema} -> 'board') IS NOT NULL`);
  const [own, grants] = await Promise.all([
    db.select({ id: pages.id, schema: pages.dbSchema }).from(pages).where(and(eq(pages.spaceId, spaceId), notArchived)),
    db.select({ pageId: pageTeamGrants.pageId }).from(pageTeamGrants).where(eq(pageTeamGrants.spaceId, spaceId)),
  ]);
  let shared: { id: string; schema: unknown }[] = [];
  if (grants.length) {
    const tree = await db.execute<{ id: string }>(sql`
      WITH RECURSIVE t(id) AS (
        SELECT id FROM app_homebase.pages WHERE id IN (${sql.join(grants.map((g) => sql`${g.pageId}::uuid`), sql`, `)}) AND deleted_at IS NULL
        UNION ALL
        SELECT p.id FROM app_homebase.pages p JOIN t ON p.parent_id = t.id WHERE p.kind <> 'row' AND p.deleted_at IS NULL
      ) SELECT id FROM t`);
    const ids = [...new Set(tree.map((r) => r.id))];
    if (ids.length) shared = await db.select({ id: pages.id, schema: pages.dbSchema }).from(pages).where(and(inArray(pages.id, ids), notArchived));
  }
  const ownIds = new Set(own.map((b) => b.id));
  return [
    ...own.filter((b) => isBoard(b.schema)).map((b) => ({ id: b.id, shared: false })),
    ...shared.filter((b) => isBoard(b.schema) && !ownIds.has(b.id)).map((b) => ({ id: b.id, shared: true })),
  ];
}

export async function teamOverview(user: CurrentUser, spaceId: string): Promise<TeamOverview> {
  // Alleen leden: getSharedSpace weigert wie geen lid is, ook een beheerder.
  const { space, members } = await getSharedSpace(user, spaceId);
  const all = await teamBoardIds(spaceId);
  const counted = all.slice(0, MAX_TEAM_BOARDS);
  const loaded = await Promise.all(
    counted.map((b) =>
      chartSource(user, b.id).then(
        (s) => ({ ...s, shared: b.shared }),
        (e) => {
          if (e instanceof AccessError) return null; // bijvoorbeeld een bord in het team waar jij niet bij kunt
          throw e;
        },
      ),
    ),
  );
  const sources = loaded.filter(Boolean) as (WorkSource & { shared: boolean; people: Record<string, string> })[];
  const items = workItems(sources);
  const today = dayKey(new Date());

  const names = new Map(members.map((m) => [m.id, m.name]));
  const memberIds = members.map((m) => m.id);
  const load = workload(items, today, memberIds)
    .filter((r) => r.open > 0)
    .map((r) => ({ id: r.person, name: names.get(r.person) ?? "Onbekend", open: r.open, late: r.overdue, week: r.week }));

  const lateByBoard = new Map<string, number>();
  const openByBoard = new Map<string, number>();
  for (const i of items) {
    if (i.parentId || !i.open) continue;
    openByBoard.set(i.boardId, (openByBoard.get(i.boardId) ?? 0) + 1);
    if (i.due && i.due < today) lateByBoard.set(i.boardId, (lateByBoard.get(i.boardId) ?? 0) + 1);
  }
  const sharedById = new Map(sources.map((s) => [s.id, s.shared]));
  const boards = battery(sources, items)
    .map((b) => ({ id: b.boardId, title: b.title || "Naamloos", total: b.total, open: openByBoard.get(b.boardId) ?? 0, late: lateByBoard.get(b.boardId) ?? 0, done: b.done, shared: sharedById.get(b.boardId) ?? false }))
    .sort((a, b) => b.late - a.late || b.open - a.open || a.title.localeCompare(b.title, "nl"));

  const personName = (id: string) => names.get(id) ?? sources.find((s) => s.people[id])?.people[id] ?? "Onbekend";
  const brief = (i: WorkItem): TeamItem => ({ rowId: i.rowId, title: i.title || "Naamloos", board: i.boardTitle, parent: i.parentTitle, due: i.due, people: i.people.map(personName) });
  const { overdue, week } = deadlinesThisWeek(items, today, true);

  return {
    team: { id: space.id, name: space.name, icon: space.icon ?? null },
    boards,
    notCounted: Math.max(0, all.length - counted.length),
    workload: load,
    overdue: overdue.slice(0, LIST_LIMIT).map(brief),
    week: week.slice(0, LIST_LIMIT).map(brief),
    weekCount: week.length,
    // recentBoardUpdates kijkt naar hoogstens 10 borden: de drukste eerst.
    updates: boards.length ? await recentBoardUpdates(user, boards.map((b) => b.id), 8) : [],
  };
}
