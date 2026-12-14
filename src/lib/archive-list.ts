import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import type { CurrentUser } from "./access";
import { listBoards } from "./board-list";
import { getBoardArchive, type ArchivedGroup } from "./databases";
import { dbSchemaSchema } from "./db-validation";

/**
 * Het overkoepelende archief (1.60, zoals in Monday): alles wat je kunt zien en dat gearchiveerd is, over al je borden.
 * Items en groepen per bord (met dezelfde rechten als op het bord), en gearchiveerde borden.
 */

export interface ArchiveBoard {
  id: string;
  title: string;
  space: string;
  canEdit: boolean;
  /** Het bord zelf staat ook in het archief. */
  boardArchived: boolean;
  groups: ArchivedGroup[];
}

export interface ArchivedBoardSummary {
  id: string;
  title: string;
  space: string;
  archivedAt: string;
  ownerName: string;
}

export async function listArchive(user: CurrentUser): Promise<{ boards: ArchiveBoard[]; archivedBoards: ArchivedBoardSummary[] }> {
  const spaces = await listBoards(user);
  const boards = spaces.flatMap((s) => s.boards.filter((b) => b.kind === "board").map((b) => ({ ...b, space: s.name })));
  const ids = boards.map((b) => b.id);
  const schemas = ids.length ? await db.select({ id: pages.id, dbSchema: pages.dbSchema }).from(pages).where(inArray(pages.id, ids)) : [];
  const withArchive = new Set(
    schemas
      .filter((r) => {
        const parsed = dbSchemaSchema.safeParse(r.dbSchema);
        const gp = parsed.success ? parsed.data.board?.groupProperty : undefined;
        return Boolean(gp && parsed.data!.properties.find((p) => p.id === gp)?.options?.some((o) => o.archive));
      })
      .map((r) => r.id),
  );
  const found = await Promise.all(
    boards
      .filter((b) => withArchive.has(b.id))
      .map(async (b): Promise<ArchiveBoard | null> => {
        const a = await getBoardArchive(user, b.id).catch(() => null);
        if (!a) return null;
        // Een lege bak telt niet; een gearchiveerde groep zonder items wel (die kun je terugzetten).
        const groups = a.groups.filter((g) => g.items.length || !g.bin);
        return groups.length ? { id: b.id, title: b.title, space: b.space, canEdit: a.canEdit, boardArchived: Boolean(b.archivedAt), groups } : null;
      }),
  );
  return {
    boards: found.filter((b): b is ArchiveBoard => b !== null).sort((a, b) => a.space.localeCompare(b.space, "nl") || a.title.localeCompare(b.title, "nl")),
    archivedBoards: boards
      .filter((b) => b.archivedAt)
      .map((b) => ({ id: b.id, title: b.title, space: b.space, archivedAt: b.archivedAt!, ownerName: b.ownerName }))
      .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt)),
  };
}
