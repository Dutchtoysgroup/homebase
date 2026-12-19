import "server-only";
import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import type { CurrentUser } from "./access";
import { listBoardChoices } from "./board-list";
import { canSeeRow } from "./board-model";
import { databaseScopes } from "./databases";
import { subitemProperty, type DbSchema } from "./db-model";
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
  const spaces = await listBoardChoices(user, opts.boardId);
  const boards: BoardRef[] = spaces.flatMap((s) =>
    s.boards.filter((b) => b.kind === "board").map((b) => ({ id: b.id, title: b.title, space: s.name, archivedAt: b.archivedAt, ownerId: b.ownerId })),
  );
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
    const byBoard = new Map(withArchive.map(w => [w.board.id, w]));
    const config = withArchive.map(w => ({
      id: w.board.id, gp: w.gp, groups: w.archiveIds, sub: subitemProperty(w.schema, w.board.id)?.id,
    }));
    // Alleen de zichtbare archiefgroepen leveren items. Een subitem volgt
    // zijn hoofditem, ook bij een andere groep. Zonder bestaand hoofditem
    // blijft het wel als los item in zijn eigen archiefgroep staan.
    const items = await db.execute<{
      id: string; title: string; board: string; grp: string; archived_at: string | null;
      archived_from: string | null; archived_by: string | null; subitems: number;
    }>(sql`
      WITH config AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(config)}::jsonb) AS c(id uuid, gp text, groups text[], sub text)
      ), candidates AS MATERIALIZED (
        SELECT p.id, p.parent_id AS board, p.title, p.archived_at, p.archived_by, p.archived_from,
          p.props ->> c.gp AS grp, p.props ->> c.gp = ANY(c.groups) AS archived,
          CASE WHEN jsonb_typeof(p.props -> c.sub) = 'array'
                AND jsonb_typeof(p.props -> c.sub -> 0) = 'string'
               THEN p.props -> c.sub ->> 0 END AS ref
        FROM config c JOIN app_homebase.pages p ON p.parent_id = c.id
        WHERE p.kind = 'row' AND p.deleted_at IS NULL
          AND (p.props ->> c.gp = ANY(c.groups) OR jsonb_typeof(p.props -> c.sub -> 0) = 'string')
      ), counted AS (
        SELECT i.*, parent.id AS linked,
          count(parent.id) OVER (PARTITION BY i.board, coalesce(parent.id, i.id))::int AS subitems
        FROM candidates i LEFT JOIN app_homebase.pages parent ON parent.deleted_at IS NULL
          AND parent.id = CASE WHEN pg_input_is_valid(i.ref, 'uuid') THEN i.ref::uuid END
      )
      SELECT id, title, board, grp, archived_at, archived_from, archived_by, subitems
      FROM counted WHERE archived AND linked IS NULL`);

    const groupCount = new Map<string, number>();
    for (const r of items) {
      const w = byBoard.get(r.board)!;
      const props = { [w.gp]: r.grp };
      if (!canSeeRow(w.schema, w.perms, props)) continue;
      const options = w.schema.properties.find((p) => p.id === w.gp)?.options ?? [];
      const group = options.find((o) => o.id === props[w.gp])!;
      const bin = isArchiveBin(group);
      const from = r.archived_from ? options.find((o) => o.id === r.archived_from && !o.archive) : undefined;
      const by = r.archived_by ?? (bin ? null : (group.archivedBy ?? null));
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
        archivedAt: r.archived_at ? new Date(r.archived_at).toISOString() : bin ? null : (group.archivedAt ?? null),
        archivedBy: by ? { id: by, name: "" } : null,
        count: r.subitems,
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
