import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import type { CurrentUser } from "./access";
import { listBoards } from "./board-list";
import { canSeeRow } from "./board-model";
import { databaseScopes } from "./databases";
import { subitemProperty, type DbSchema, type Props } from "./db-model";
import { can } from "./permissions";
import { isArchiveBin } from "./archive-model";

/**
 * Het archief (1.60, overzicht in 1.64), zoals in Monday: één lijst van alles wat gearchiveerd is op de borden die jij
 * kunt zien. Items, groepen en borden, met wanneer, door wie en waar vandaan. Wordt gebruikt door de pagina Archief,
 * het venster Archief van een bord (`boardId`) en de API (list_archive).
 *
 * Snel: we laden niet langer elk bord helemaal, maar alleen de rijen die in een archiefgroep staan (één query over alle
 * borden), plus het aantal subitems. Rechten zijn dezelfde als op het bord: afgeschermde groepen zie je niet.
 */

export type ArchiveKind = "item" | "group" | "board";

export interface ArchiveGroupRef {
  id: string;
  name: string;
  color: string;
}

export interface ArchiveEntry {
  kind: ArchiveKind;
  /** Het item, de groep (optie-id) of het bord. */
  id: string;
  title: string;
  boardId: string;
  boardTitle: string;
  space: string;
  /** Item: de groep waar het vandaan kwam (Terugzetten zet het daar terug), als die nog bestaat. */
  from: ArchiveGroupRef | null;
  /** Item dat in een gearchiveerde groep staat: die groep. Het komt terug met de groep, of los via Terugzetten. */
  inGroup: ArchiveGroupRef | null;
  /** Wanneer gearchiveerd. Leeg als het onbekend is (gearchiveerd vóór Homebase dat bijhield). */
  archivedAt: string | null;
  archivedBy: { id: string; name: string } | null;
  /** Item: aantal subitems (gaan mee). Groep: aantal items erin. */
  count: number;
  /** Mag jij dit terugzetten (bewerkrecht op het bord; voor een bord: beheerrecht)? */
  canRestore: boolean;
}

export interface ArchiveBoardInfo {
  id: string;
  title: string;
  space: string;
  /** Het bord zelf staat in het archief. */
  boardArchived: boolean;
  /** De gewone groepen, voor "Terugzetten naar…". */
  groups: ArchiveGroupRef[];
}

export interface ArchiveOverview {
  entries: ArchiveEntry[];
  boards: ArchiveBoardInfo[];
  /** Wie kijkt (voor het filter "Door mij"). */
  me: string;
}

type BoardRef = { id: string; title: string; space: string; archivedAt: string | null; ownerId: string };

export async function listArchive(user: CurrentUser, opts: { boardId?: string } = {}): Promise<ArchiveOverview> {
  const spaces = await listBoards(user);
  let boards: BoardRef[] = spaces.flatMap((s) =>
    s.boards.filter((b) => b.kind === "board").map((b) => ({ id: b.id, title: b.title, space: s.name, archivedAt: b.archivedAt, ownerId: b.ownerId })),
  );
  if (opts.boardId) boards = boards.filter((b) => b.id === opts.boardId);
  if (!boards.length) return { entries: [], boards: [], me: user.id };

  const scopes = await databaseScopes(user, boards.map((b) => b.id));
  const entries: ArchiveEntry[] = [];
  const info: ArchiveBoardInfo[] = [];
  const userIds = new Set<string>();
  // Per bord: de archiefgroepen (die jij mag zien) en welke kolom de groep is.
  const withArchive: { board: BoardRef; schema: DbSchema; gp: string; archiveIds: string[]; canEdit: boolean; perms: Parameters<typeof canSeeRow>[1] }[] = [];

  for (const b of boards) {
    const scope = scopes.get(b.id);
    if (!scope?.schema.board) continue;
    const { schema, perms, level } = scope;
    const gp = schema.board!.groupProperty;
    const options = schema.properties.find((p) => p.id === gp)?.options ?? [];
    const canEdit = can.edit(level);
    const visible = options.filter((o) => perms.manage || !perms.hiddenGroups.has(o.id));
    info.push({
      id: b.id,
      title: b.title,
      space: b.space,
      boardArchived: Boolean(b.archivedAt),
      groups: visible.filter((o) => !o.archive).map((o) => ({ id: o.id, name: o.name, color: o.color })),
    });
    if (b.archivedAt) {
      entries.push({
        kind: "board",
        id: b.id,
        title: b.title,
        boardId: b.id,
        boardTitle: b.title,
        space: b.space,
        from: null,
        inGroup: null,
        archivedAt: b.archivedAt,
        archivedBy: null,
        count: 0,
        canRestore: can.manage(level) || b.ownerId === user.id,
      });
    }
    const archiveGroups = visible.filter((o) => o.archive);
    if (archiveGroups.length) withArchive.push({ board: b, schema, gp, archiveIds: archiveGroups.map((o) => o.id), canEdit, perms });
  }

  // Wie een bord archiveerde staat bij het bord zelf.
  const archivedBoardIds = entries.filter((e) => e.kind === "board").map((e) => e.id);
  const boardBy = archivedBoardIds.length
    ? new Map((await db.select({ id: pages.id, by: pages.archivedBy }).from(pages).where(inArray(pages.id, archivedBoardIds))).map((r) => [r.id, r.by]))
    : new Map<string, string | null>();

  if (withArchive.length) {
    // Eén query: alle rijen die zelf in een archiefgroep staan, over alle borden.
    const conditions = withArchive.map(
      (w) => sql`(${pages.parentId} = ${w.board.id} AND ${pages.props} ->> ${w.gp} IN (${sql.join(w.archiveIds.map((id) => sql`${id}`), sql`, `)}))`,
    );
    const found = await db
      .select({ id: pages.id, title: pages.title, parentId: pages.parentId, props: pages.props, archivedAt: pages.archivedAt, archivedBy: pages.archivedBy, archivedFrom: pages.archivedFrom })
      .from(pages)
      .where(and(eq(pages.kind, "row"), isNull(pages.deletedAt), sql`(${sql.join(conditions, sql` OR `)})`));

    const byBoard = new Map(withArchive.map((w) => [w.board.id, w]));
    const subOf = new Map(withArchive.map((w) => [w.board.id, subitemProperty(w.schema, w.board.id)]));
    const parentRef = (boardId: string, props: Props): string | null => {
      const sub = subOf.get(boardId);
      const ref = sub ? props[sub.id] : null;
      return Array.isArray(ref) && typeof ref[0] === "string" ? ref[0] : null;
    };

    // Subitems horen bij de groep van hun hoofditem (zoals op het bord). Staat het hoofditem niet in het archief, dan
    // is het subitem dat ook niet; is het hoofditem weg, dan telt het subitem als los item.
    const archivedIds = new Set(found.map((r) => r.id));
    const subRows = found.filter((r) => parentRef(r.parentId!, (r.props as Props | null) ?? {}));
    const otherParents = [...new Set(subRows.map((r) => parentRef(r.parentId!, (r.props as Props) ?? {})!).filter((id) => !archivedIds.has(id)))];
    const liveParents = otherParents.length
      ? new Set((await db.select({ id: pages.id }).from(pages).where(and(inArray(pages.id, otherParents), isNull(pages.deletedAt)))).map((r) => r.id))
      : new Set<string>();

    const items = found.filter((r) => {
      const parent = parentRef(r.parentId!, (r.props as Props | null) ?? {});
      return !parent || (!archivedIds.has(parent) && !liveParents.has(parent));
    });

    // Aantal subitems per gearchiveerd item: alle subitems die naar het item wijzen, in welke groep ze zelf ook staan.
    const itemIds = items.map((r) => r.id);
    const subCount = new Map<string, number>();
    const withSub = withArchive.filter((w) => subOf.get(w.board.id) && items.some((r) => r.parentId === w.board.id));
    if (withSub.length && itemIds.length) {
      // Het hoofditem waar een subitem naar wijst; de subitemkolom verschilt per bord.
      const ref = sql<string | null>`CASE ${pages.parentId} ${sql.join(withSub.map((w) => sql`WHEN ${w.board.id} THEN ${pages.props} -> ${subOf.get(w.board.id)!.id} ->> 0`), sql` `)} END`;
      const subs = await db
        .select({ parent: ref, n: sql<number>`count(*)::int` })
        .from(pages)
        .where(and(eq(pages.kind, "row"), isNull(pages.deletedAt), inArray(pages.parentId, withSub.map((w) => w.board.id)), sql`${ref} IN (${sql.join(itemIds.map((id) => sql`${id}`), sql`, `)})`))
        .groupBy(sql`1`);
      for (const s of subs) if (s.parent) subCount.set(s.parent, s.n);
    }

    const groupCount = new Map<string, number>();
    for (const r of items) {
      const w = byBoard.get(r.parentId!)!;
      const props = (r.props as Props | null) ?? {};
      if (!canSeeRow(w.schema, w.perms, props)) continue;
      const options = w.schema.properties.find((p) => p.id === w.gp)?.options ?? [];
      const group = options.find((o) => o.id === props[w.gp])!;
      const bin = isArchiveBin(group);
      const from = r.archivedFrom ? options.find((o) => o.id === r.archivedFrom && !o.archive) : undefined;
      const by = r.archivedBy ?? (bin ? null : (group.archivedBy ?? null));
      if (by) userIds.add(by);
      if (!bin) groupCount.set(`${w.board.id}:${group.id}`, (groupCount.get(`${w.board.id}:${group.id}`) ?? 0) + 1);
      entries.push({
        kind: "item",
        id: r.id,
        title: r.title,
        boardId: w.board.id,
        boardTitle: w.board.title,
        space: w.board.space,
        from: from ? { id: from.id, name: from.name, color: from.color } : null,
        inGroup: bin ? null : { id: group.id, name: group.name, color: group.color },
        // In een gearchiveerde groep: de datum van de groep, tenzij het item zelf een datum heeft.
        archivedAt: r.archivedAt ? r.archivedAt.toISOString() : bin ? null : (group.archivedAt ?? null),
        archivedBy: by ? { id: by, name: "" } : null,
        count: subCount.get(r.id) ?? 0,
        canRestore: w.canEdit,
      });
    }

    // De gearchiveerde groepen zelf (niet de bak met losse items).
    for (const w of withArchive) {
      const options = w.schema.properties.find((p) => p.id === w.gp)?.options ?? [];
      for (const g of options) {
        if (!g.archive || !w.archiveIds.includes(g.id) || isArchiveBin(g)) continue;
        if (g.archivedBy) userIds.add(g.archivedBy);
        entries.push({
          kind: "group",
          id: g.id,
          title: g.name,
          boardId: w.board.id,
          boardTitle: w.board.title,
          space: w.board.space,
          from: null,
          inGroup: { id: g.id, name: g.name, color: g.color },
          archivedAt: g.archivedAt ?? null,
          archivedBy: g.archivedBy ? { id: g.archivedBy, name: "" } : null,
          count: groupCount.get(`${w.board.id}:${g.id}`) ?? 0,
          // Een groep terugzetten verandert het schema: dat mag wie het bord mag bewerken.
          canRestore: w.canEdit,
        });
      }
    }
  }

  for (const e of entries) if (e.kind === "board") {
    const by = boardBy.get(e.id);
    if (by) {
      userIds.add(by);
      e.archivedBy = { id: by, name: "" };
    }
  }
  const names = userIds.size
    ? new Map((await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...userIds]))).map((u) => [u.id, u.name]))
    : new Map<string, string>();
  for (const e of entries) {
    if (!e.archivedBy) continue;
    const name = names.get(e.archivedBy.id);
    e.archivedBy = name ? { id: e.archivedBy.id, name } : null;
  }

  // Nieuwste eerst; zonder datum achteraan, op naam.
  entries.sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? "") || a.title.localeCompare(b.title, "nl"));
  info.sort((a, b) => a.space.localeCompare(b.space, "nl") || a.title.localeCompare(b.title, "nl"));
  return { entries, boards: info, me: user.id };
}
