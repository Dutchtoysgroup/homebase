import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, boardAutomations, boardChecklists, users } from "@/db/schema";
import { AccessError, getPageAccess, getPageAccessCached, inPageAudience, type CurrentUser } from "./access";
import { can } from "./permissions";
import { isBoard } from "./board-model";
import { DUE_NAMES, statusDueProperty } from "./notes-model";
import { checklistItems, toggleDone, type ChecklistItemId, type ChecklistNotes, type ChecklistSource, type ChecklistState } from "./board-checklist-model";
import type { DbSchema } from "./db-model";

/**
 * Overstapchecklist per bord (fase 7, plan 6.3); de regels staan in board-checklist-model.ts. De Monday-import zet
 * hem aan; voor andere borden start je hem zelf (⋯ › Overstapchecklist). Zien mag iedereen met toegang tot het bord;
 * starten, afvinken en sluiten mogen de eigenaar en wie volledige toegang heeft (net als eigenaar en archiveren).
 */

async function loadBoard(user: CurrentUser, boardId: string, cached = false) {
  const access = cached ? await getPageAccessCached(user, boardId) : await getPageAccess(user, boardId);
  if (access.page.kind !== "database" || !isBoard(access.page.dbSchema)) throw new AccessError("Dit is geen bord.");
  const ownerId = access.page.ownerId ?? access.page.createdBy;
  return { access, canManage: ownerId === user.id || can.manage(access.level) };
}

async function requireManager(user: CurrentUser, boardId: string) {
  const b = await loadBoard(user, boardId);
  if (!b.canManage) throw new AccessError("Alleen de eigenaar en wie volledige toegang heeft, mogen de overstapchecklist bijwerken.");
  if (b.access.page.deletedAt) throw new AccessError("Dit bord staat in de prullenbak.");
  return b;
}

export type BoardChecklist = ChecklistState & { canManage: boolean };

/** De checklist van een bord, of null als er (nog) geen is. */
export async function getBoardChecklist(user: CurrentUser, boardId: string): Promise<BoardChecklist | null> {
  const { access, canManage } = await loadBoard(user, boardId, true);
  const [row] = await db.select({
    source: boardChecklists.source,
    notes: boardChecklists.notes,
    done: boardChecklists.done,
    closedAt: boardChecklists.closedAt,
    audience: sql<number>`(SELECT count(*)::int FROM ${users} WHERE ${inPageAudience(boardId)})`,
    automations: sql<number>`(SELECT count(*)::int FROM ${boardAutomations} WHERE ${boardAutomations.pageId} = ${boardId})`,
  }).from(boardChecklists).where(eq(boardChecklists.pageId, boardId));
  if (!row) return null;
  const schema = access.page.dbSchema as DbSchema;
  // Een deadline telt als hij gekozen is of zo heet; de eerste de beste datumkolom (de terugval) telt niet.
  const due = statusDueProperty(schema);
  const hasDue = Boolean(due && (schema.board?.dueProperty === due.id || DUE_NAMES.includes(due.name.trim().toLowerCase())));
  const state = checklistItems({
    source: row.source,
    notes: row.notes,
    done: row.done,
    closed: Boolean(row.closedAt),
    facts: { audience: row.audience, views: schema.views.length, hasDue, automations: row.automations },
  });
  return { ...state, canManage };
}

/** Voor de Monday-import: zonder rechtencontrole (de import maakte het bord net zelf). */
export async function createChecklistForImport(actorId: string, boardId: string, notes: ChecklistNotes) {
  await db.insert(boardChecklists).values({ pageId: boardId, source: "monday", notes, createdBy: actorId }).onConflictDoNothing();
}

export async function startBoardChecklist(user: CurrentUser, boardId: string, source: ChecklistSource = "hand") {
  await requireManager(user, boardId);
  const existing = await db.query.boardChecklists.findFirst({ where: eq(boardChecklists.pageId, boardId) });
  if (existing) {
    if (existing.closedAt) await db.update(boardChecklists).set({ closedAt: null, updatedAt: new Date() }).where(eq(boardChecklists.pageId, boardId));
  } else {
    await db.insert(boardChecklists).values({ pageId: boardId, source, createdBy: user.id });
    await db.insert(auditLog).values({ actorId: user.id, action: "bord.overstap", pageId: boardId, details: { start: true } });
  }
  return (await getBoardChecklist(user, boardId))!;
}

export async function setChecklistItem(user: CurrentUser, boardId: string, item: ChecklistItemId, done: boolean) {
  await requireManager(user, boardId);
  const row = await db.query.boardChecklists.findFirst({ where: eq(boardChecklists.pageId, boardId) });
  if (!row) throw new AccessError("Dit bord heeft geen overstapchecklist. Start hem eerst.");
  await db.update(boardChecklists).set({ done: toggleDone(row.done, item, done), updatedAt: new Date() }).where(eq(boardChecklists.pageId, boardId));
  return (await getBoardChecklist(user, boardId))!;
}

/** Sluiten (klaar of niet meer nodig) of weer openen. Gesloten blijft hij bewaard; via ⋯ open je hem opnieuw. */
export async function closeBoardChecklist(user: CurrentUser, boardId: string, closed: boolean) {
  await requireManager(user, boardId);
  const r = await db
    .update(boardChecklists)
    .set({ closedAt: closed ? new Date() : null, updatedAt: new Date() })
    .where(eq(boardChecklists.pageId, boardId))
    .returning({ id: boardChecklists.pageId });
  if (!r.length) throw new AccessError("Dit bord heeft geen overstapchecklist.");
  await db.insert(auditLog).values({ actorId: user.id, action: "bord.overstap", pageId: boardId, details: { closed } });
  return (await getBoardChecklist(user, boardId))!;
}
