import "server-only";
import * as Y from "yjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { AccessError, createPage, getPageAccess, requirePageLevel, type CurrentUser } from "./access";
import { can } from "./permissions";
import { isBoard } from "./board-model";
import { dashboardOf, MAX_DASHBOARD_BOARDS, starterBlocks, uniqueBoards, withDashboard } from "./dashboard-model";
import { liveBoardIds } from "./yjs-text";
import { t } from "./teksten";

/**
 * Dashboards (1.59): een pagina die andere borden verbindt en bij Borden staat. Zie src/lib/dashboard-model.ts.
 */

/** De borden die de blokken in een opgeslagen document tonen (kalender, werkblok, grafiek, bord). */
export function boardsInDoc(state: Uint8Array | null | undefined): string[] {
  if (!state?.length) return [];
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    return liveBoardIds(doc);
  } catch {
    return [];
  } finally {
    doc.destroy();
  }
}

async function boardsOnPage(pageId: string): Promise<string[]> {
  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  return boardsInDoc(row?.doc ? new Uint8Array(row.doc) : null);
}

/** Zet een pagina als dashboard bij Borden (of haal hem daar weg). De pagina en haar blokken blijven zoals ze zijn. */
export async function setDashboard(user: CurrentUser, pageId: string, on: boolean) {
  const access = await requirePageLevel(user, pageId, can.edit);
  if (access.page.kind !== "page") throw new AccessError(t("dashboard.alleenPagina"));
  if (access.page.deletedAt) throw new AccessError("Deze pagina staat in de prullenbak.");
  const [row] = await db.select({ content: pages.content }).from(pages).where(eq(pages.id, pageId));
  const boards = on ? await boardsOnPage(pageId) : [];
  if (!on && !dashboardOf(row?.content)) return { dashboard: false, boards: [] };
  await db.update(pages).set({ content: withDashboard(row?.content, on ? { boards } : null) }).where(eq(pages.id, pageId));
  return { dashboard: on, boards };
}

/** Controleert dat je elk bord kunt openen en dat het echt een bord is. */
async function checkBoards(user: CurrentUser, ids: string[]): Promise<string[]> {
  const list = uniqueBoards(ids);
  if (!list.length) throw new AccessError(t("dashboard.kiesBord"));
  if (list.length > MAX_DASHBOARD_BOARDS) throw new AccessError(t("dashboard.teVeel", { n: MAX_DASHBOARD_BOARDS }));
  for (const id of list) {
    const access = await getPageAccess(user, id).catch(() => null);
    if (!access || access.page.kind !== "database" || !isBoard(access.page.dbSchema) || access.page.deletedAt) {
      throw new AccessError(t("dashboard.geenBord"));
    }
  }
  return list;
}

/**
 * Een nieuw dashboard in een ruimte (of onder een pagina), met een kalender van de deadlines van de gekozen borden.
 * Over de volle breedte, zoals een dashboard in Monday.
 */
export async function createDashboard(user: CurrentUser, input: { spaceId?: string; parentId?: string | null; title: string; boardIds: string[] }) {
  const boards = await checkBoards(user, input.boardIds);
  const title = input.title.trim().slice(0, 300) || t("dashboard.naamloos");
  const page = await createPage(user, { spaceId: input.spaceId, parentId: input.parentId ?? null, title });
  // Eerst het kenmerk: de eerste opslag van de inhoud rekent dan de verbonden borden uit.
  await db.update(pages).set({ content: withDashboard(null, { boards }), fullWidth: true }).where(eq(pages.id, page.id));
  const { writeContent } = await import("./api/content");
  await writeContent(user, page.id, { blocks: starterBlocks(boards, { intro: t("dashboard.startUitleg"), calendar: t("dashboard.startKalender") }), mode: "replace" });
  return { id: page.id, title, spaceId: page.spaceId, boards };
}
