import "server-only";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { files, pages } from "@/db/schema";
import { can } from "./permissions";
import { AccessError, ensurePrivateSpace, getPageAccess, getSpaceAccess, requirePageLevel, type CurrentUser } from "./access";
import { remapDoc, remapJson } from "./id-remap";

/** Meer pagina's (subpagina's en databaserijen samen) kopiëren we niet in één keer. */
export const MAX_DUPLICATE_PAGES = 1000;

export interface DuplicateResult {
  id: string;
  title: string;
  spaceId: string;
  parentId: string | null;
  /** Aantal gekopieerde pagina's, inclusief subpagina's en databaserijen. */
  count: number;
  /** De kopie staat in je privé-ruimte omdat je naast het origineel niets mag maken. */
  inPrivateSpace: boolean;
}

/** Titel van de kopie: "Plan" wordt "Plan (kopie)". Een naamloze pagina blijft naamloos. */
export function copyTitle(title: string) {
  const t = title.trim();
  return t ? `${t} (kopie)`.slice(0, 300) : "";
}

/** Plek van de kopie: direct onder het origineel, tussen het origineel en het volgende broertje of zusje. */
async function positionAfter(page: { spaceId: string; parentId: string | null; position: number }) {
  const [next] = await db
    .select({ position: pages.position })
    .from(pages)
    .where(
      and(
        eq(pages.spaceId, page.spaceId),
        page.parentId ? eq(pages.parentId, page.parentId) : isNull(pages.parentId),
        gt(pages.position, page.position),
      ),
    )
    .orderBy(asc(pages.position))
    .limit(1);
  return next ? (page.position + next.position) / 2 : page.position + 1;
}

async function positionAtEnd(spaceId: string, parentId: string | null) {
  const [row] = await db
    .select({ max: sql<number | null>`max(${pages.position})` })
    .from(pages)
    .where(and(eq(pages.spaceId, spaceId), parentId ? eq(pages.parentId, parentId) : isNull(pages.parentId)));
  return (row?.max ?? 0) + 1;
}

/** Mag de gebruiker naast het origineel iets maken? Zo niet, dan komt de kopie bovenaan in de eigen privé-ruimte. */
async function placeFor(user: CurrentUser, page: { spaceId: string; parentId: string | null; position: number }) {
  try {
    if (page.parentId) {
      const parent = await requirePageLevel(user, page.parentId, can.edit);
      if (parent.page.kind === "page") return { spaceId: page.spaceId, parentId: page.parentId, position: await positionAfter(page), fallback: false };
    } else {
      const space = await getSpaceAccess(user, page.spaceId);
      if (can.edit(space.level)) return { spaceId: page.spaceId, parentId: null, position: await positionAfter(page), fallback: false };
    }
  } catch (e) {
    if (!(e instanceof AccessError)) throw e;
  }
  const own = await ensurePrivateSpace(user);
  return { spaceId: own.id, parentId: null, position: await positionAtEnd(own.id, null), fallback: true };
}

/**
 * Dupliceert een pagina of database met alles eronder: subpagina's, databases met hun rijen, de inhoud en de
 * bestanden (R74). Lezen is genoeg; de kopie komt naast het origineel als je daar mag bewerken, en anders in je
 * privé-ruimte. Gedeelde rechten en favorieten gaan niet mee. Verwijzingen binnen de kopie (database-blokken,
 * relaties tussen rijen, bestanden) wijzen naar de kopie.
 */
export async function duplicatePage(user: CurrentUser, pageId: string): Promise<DuplicateResult> {
  const source = await getPageAccess(user, pageId);
  if (source.page.deletedAt || source.ancestors.some((a) => a.deletedAt)) {
    throw new AccessError("Deze pagina staat in de prullenbak. Zet hem eerst terug.");
  }
  if (source.page.kind === "row") throw new AccessError("Een rij dupliceer je niet los; hij hoort bij zijn database.");

  const tree = await db.execute<{ id: string; depth: number }>(sql`
    WITH RECURSIVE tree AS (
      SELECT id, 0 AS depth FROM pages WHERE id = ${pageId}
      UNION ALL
      SELECT p.id, t.depth + 1 FROM pages p JOIN tree t ON p.parent_id = t.id
      WHERE p.deleted_at IS NULL AND t.depth < 100
    )
    SELECT id, depth FROM tree ORDER BY depth`);
  if (tree.length > MAX_DUPLICATE_PAGES) {
    throw new AccessError(`Deze pagina heeft meer dan ${MAX_DUPLICATE_PAGES} subpagina's en rijen. Dupliceer een deel ervan.`);
  }
  const depth = new Map(tree.map((r) => [r.id, r.depth]));
  const ids = tree.map((r) => r.id);

  // Borden met afgeschermde kolommen of groepen: een kopie zou alles zichtbaar maken. Alleen wie het hele bord mag
  // zien (volledige toegang) kan het dupliceren.
  const restricted = await db.execute<{ page_id: string }>(sql`SELECT DISTINCT page_id FROM board_rules WHERE page_id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`);
  for (const r of restricted) {
    const a = await getPageAccess(user, r.page_id);
    if (!can.manage(a.level)) throw new AccessError("Hier zit een bord in met afgeschermde kolommen of groepen. Alleen wie volledige toegang tot dat bord heeft, kan het dupliceren.");
  }

  const [rows, fileRows] = await Promise.all([
    db.select().from(pages).where(inArray(pages.id, ids)),
    db.select().from(files).where(inArray(files.pageId, ids)),
  ]);
  rows.sort((a, b) => depth.get(a.id)! - depth.get(b.id)!);

  const map = new Map<string, string>();
  for (const id of ids) map.set(id, randomUUID());
  for (const f of fileRows) map.set(f.id, randomUUID());

  const place = await placeFor(user, source.page);
  const now = new Date();
  const copies = rows.map((p) => {
    const root = p.id === pageId;
    let doc = p.doc;
    if (doc) {
      const y = new Y.Doc();
      Y.applyUpdate(y, new Uint8Array(doc));
      if (remapDoc(y, map)) doc = Buffer.from(Y.encodeStateAsUpdate(y));
      y.destroy();
    }
    return {
      id: map.get(p.id)!,
      spaceId: place.spaceId,
      parentId: root ? place.parentId : map.get(p.parentId!)!,
      kind: p.kind,
      dbSchema: remapJson(p.dbSchema, map),
      props: remapJson(p.props, map),
      title: root ? copyTitle(p.title) : p.title,
      icon: p.icon,
      fullWidth: p.fullWidth,
      position: root ? place.position : p.position,
      content: remapJson(p.content, map),
      doc,
      searchText: p.searchText,
      createdBy: user.id,
      updatedBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
  });

  await db.transaction(async (tx) => {
    // Ouders eerst (op diepte gesorteerd), in brokken zodat één query niet te groot wordt.
    for (let i = 0; i < copies.length; i += 100) await tx.insert(pages).values(copies.slice(i, i + 100));
    if (fileRows.length) {
      // Hetzelfde opgeslagen bestand, een eigen regel per kopie: zo blijft het staan als het origineel wordt opgeruimd.
      await tx.insert(files).values(
        fileRows.map((f) => ({
          id: map.get(f.id)!,
          pageId: map.get(f.pageId)!,
          name: f.name,
          contentType: f.contentType,
          size: f.size,
          storageKey: f.storageKey,
          uploadedBy: f.uploadedBy,
          createdAt: f.createdAt,
        })),
      );
    }
  });

  const root = copies[0];
  return { id: root.id, title: root.title, spaceId: root.spaceId, parentId: root.parentId, count: copies.length, inPrivateSpace: place.fallback };
}
