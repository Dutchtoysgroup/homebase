import "server-only";
import * as Y from "yjs";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, pageVersions, users } from "@/db/schema";
import { AccessError, getPageAccess, renamePage, type CurrentUser } from "./access";
import { can } from "./permissions";
import { FRAGMENT } from "./yjs-text";
import { decompressVersionDoc } from "./doc-codec";

/**
 * Paginageschiedenis, zoals in Notion: eerdere standen van de inhoud bekijken en terugzetten.
 *
 * - Versies ontstaan vanzelf in applyDocUpdate (src/lib/docs.ts): de stand vlak vóór een wijziging, hoogstens eens
 *   per tien minuten per pagina.
 * - Bekijken mag wie de pagina mag lezen; terugzetten vraagt bewerkrecht. Terugzetten bewaart eerst de huidige
 *   stand, zodat ook dat weer ongedaan kan.
 * - Na 90 dagen worden versies opgeruimd (pruneVersions, in de achtergrondtaken).
 */

export const KEEP_DAYS = 90;

export interface VersionItem {
  id: string;
  title: string;
  editedAt: string;
  editedByName: string | null;
  /** Bewaard bij het terugzetten van een andere versie. */
  restore: boolean;
}

export interface VersionList {
  current: { title: string; updatedAt: string; updatedByName: string | null };
  versions: VersionItem[];
  canRestore: boolean;
}

export async function listVersions(user: CurrentUser, pageId: string, limit = 100): Promise<VersionList> {
  const access = await getPageAccess(user, pageId);
  if (access.page.kind === "database") throw new AccessError("Een database heeft geen tekst en dus geen geschiedenis.");
  const [rows, [cur]] = await Promise.all([
    db
      .select({ id: pageVersions.id, title: pageVersions.title, editedAt: pageVersions.editedAt, name: users.name, reason: pageVersions.reason })
      .from(pageVersions)
      .leftJoin(users, eq(users.id, pageVersions.editedBy))
      .where(eq(pageVersions.pageId, pageId))
      .orderBy(desc(pageVersions.createdAt))
      .limit(Math.min(Math.max(limit, 1), 200)),
    db.select({ name: users.name }).from(pages).leftJoin(users, eq(users.id, pages.updatedBy)).where(eq(pages.id, pageId)),
  ]);
  return {
    current: { title: access.page.title, updatedAt: access.page.updatedAt.toISOString(), updatedByName: cur?.name ?? null },
    versions: rows.map((r) => ({ id: r.id, title: r.title, editedAt: r.editedAt.toISOString(), editedByName: r.name, restore: Boolean(r.reason) })),
    canRestore: can.edit(access.level) && !access.page.deletedAt,
  };
}

async function loadVersion(user: CurrentUser, versionId: string) {
  const [v] = await db.select().from(pageVersions).where(eq(pageVersions.id, versionId));
  if (!v) throw new AccessError("Deze versie bestaat niet (meer).");
  const access = await getPageAccess(user, v.pageId);
  return { v, access };
}

/** Eén gedeelde server-editor (en jsdom-document) met de API, anders botsen de DOM-globals. */
const editor = async () => (await import("./api/content")).editor();

function blocksOf(ed: Awaited<ReturnType<typeof editor>>, state: Buffer) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, new Uint8Array(decompressVersionDoc(state)));
    return ed.yDocToBlocks(doc, FRAGMENT);
  } finally {
    doc.destroy();
  }
}

/**
 * Een versie om te bekijken: als (eenvoudige) HTML, en als Markdown voor de API. De browser toont de HTML in een
 * afgeschermd venster zonder scripts.
 */
export async function versionContent(user: CurrentUser, versionId: string) {
  const { v } = await loadVersion(user, versionId);
  const ed = await editor();
  const blocks = blocksOf(ed, v.doc);
  return {
    id: v.id,
    pageId: v.pageId,
    title: v.title,
    editedAt: v.editedAt.toISOString(),
    html: await ed.blocksToHTMLLossy(blocks),
    markdown: await ed.blocksToMarkdownLossy(blocks),
  };
}

/** Zet een oudere versie terug: inhoud en titel. De huidige stand wordt eerst als versie bewaard. */
export async function restoreVersion(user: CurrentUser, versionId: string) {
  const { v, access } = await loadVersion(user, versionId);
  if (!can.edit(access.level)) throw new AccessError("Je mag deze pagina niet bewerken.");
  if (access.page.deletedAt) throw new AccessError("Deze pagina staat in de prullenbak.");
  const ed = await editor();
  const blocks = blocksOf(ed, v.doc);
  const { writeContent } = await import("./api/content");
  const when = v.editedAt.toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "medium", timeStyle: "short" });
  await writeContent(user, v.pageId, { blocks, mode: "replace" }, { versionReason: `Voor het terugzetten van de versie van ${when}` });
  if (v.title !== access.page.title) await renamePage(user, v.pageId, v.title);
  return { pageId: v.pageId };
}

/** Versies ouder dan 90 dagen weghalen. */
export async function pruneVersions(): Promise<number> {
  const gone = await db
    .delete(pageVersions)
    .where(lt(pageVersions.createdAt, sql`now() - make_interval(days => ${KEEP_DAYS})`))
    .returning({ id: pageVersions.id });
  return gone.length;
}

/** Aantal versies van een pagina (voor tests en het menu). */
export async function versionCount(pageId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(pageVersions).where(and(eq(pageVersions.pageId, pageId)));
  return r?.n ?? 0;
}
