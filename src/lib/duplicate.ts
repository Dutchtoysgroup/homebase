import "server-only";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { boardAutomations, boardRules, files, pageGrants, pageTeamGrants, pages } from "@/db/schema";
import { can } from "./permissions";
import { AccessError, ensurePrivateSpace, getPageAccess, getSpaceAccess, requirePageLevel, type CurrentUser } from "./access";
import { remapDoc, remapJson } from "./id-remap";
import { zonderTeamSjabloon } from "./team-sjabloon-model";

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
  /** Meegekopieerde automatiseringen. */
  automations: number;
  /** Meegekopieerde rechten: regels voor kolommen en groepen, en met wie het gedeeld is. */
  rules: number;
  grants: number;
}

/** Wat er meegaat bij dupliceren (plan 4.9). */
export interface DuplicateOptions {
  /** De items (rijen) van borden en databases. Standaard ja; zonder items krijg je een leeg bord met dezelfde opzet. */
  rows?: boolean;
  /** De automatiseringen van de borden. Standaard ja; met Teams of een webhook alleen als je die mag wijzigen. */
  automations?: boolean;
  /**
   * De rechten: wie welke kolommen en groepen ziet en aanpast, en met wie het bovenste bord of de bovenste pagina
   * gedeeld is. Standaard nee; alleen wie volledige toegang tot het origineel heeft, kan ze meenemen.
   */
  permissions?: boolean;
}

/** Titel van de kopie: "Plan" wordt "Plan (kopie)". Een naamloze pagina blijft naamloos. */
export function copyTitle(title: string) {
  const t = title.trim();
  return t ? `${t} (kopie)`.slice(0, 300) : "";
}

/** Heeft deze automatisering een actie met een geheime link (Teams of webhook)? */
function hasPrivateLink(actions: unknown) {
  return Array.isArray(actions) && actions.some((x) => x?.type === "teams" || x?.type === "webhook");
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
 * bestanden (R74), en de automatiseringen van de borden (4.9). Lezen is genoeg; de kopie komt naast het origineel als
 * je daar mag bewerken, en anders in je privé-ruimte. Een automatisering naar Teams of een webhook gaat alleen mee als
 * je hem op het origineel mag wijzigen. Favorieten gaan niet mee, rechten alleen als je dat vraagt en
 * volledige toegang hebt. Verwijzingen binnen de kopie (database-blokken, relaties tussen rijen, bestanden, borden in
 * automatiseringen) wijzen naar de kopie. Zonder items (`rows: false`) blijven rijen en alles eronder achter.
 */
export async function duplicatePage(user: CurrentUser, pageId: string, opts: DuplicateOptions = {}): Promise<DuplicateResult> {
  const withRows = opts.rows ?? true;
  const withAutomations = opts.automations ?? true;
  const source = await getPageAccess(user, pageId);
  if (source.page.deletedAt || source.ancestors.some((a) => a.deletedAt)) {
    throw new AccessError("Deze pagina staat in de prullenbak. Zet hem eerst terug.");
  }
  if (source.page.kind === "row") throw new AccessError("Een item dupliceer je niet los; het hoort bij zijn bord.");

  const tree = await db.execute<{ id: string; depth: number }>(sql`
    WITH RECURSIVE tree AS (
      SELECT id, 0 AS depth FROM pages WHERE id = ${pageId}
      UNION ALL
      SELECT p.id, t.depth + 1 FROM pages p JOIN tree t ON p.parent_id = t.id
      WHERE p.deleted_at IS NULL AND t.depth < 100 AND (${withRows} OR p.kind <> 'row')
    )
    SELECT id, depth FROM tree ORDER BY depth`);
  if (tree.length > MAX_DUPLICATE_PAGES) {
    throw new AccessError(`Deze pagina heeft meer dan ${MAX_DUPLICATE_PAGES} subpagina's en items. Dupliceer een deel ervan.`);
  }
  const depth = new Map(tree.map((r) => [r.id, r.depth]));
  const ids = tree.map((r) => r.id);

  // Borden met afgeschermde kolommen of groepen: een kopie zou alles zichtbaar maken. Alleen wie het hele bord mag
  // zien (volledige toegang) kan het dupliceren.
  // Zonder items valt er niets af te schermen, dan mag iedereen die het bord ziet de opzet kopiëren.
  const restricted = await db.execute<{ page_id: string }>(sql`SELECT DISTINCT page_id FROM board_rules WHERE page_id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`);
  if (withRows) {
    for (const r of restricted) {
      const a = await getPageAccess(user, r.page_id);
      if (!can.manage(a.level)) throw new AccessError("Hier zit een bord in met afgeschermde kolommen of groepen. Alleen wie volledige toegang tot dat bord heeft, kan het met items dupliceren.");
    }
  }
  if (opts.permissions && !can.manage(source.level)) {
    throw new AccessError("Alleen wie volledige toegang heeft, kan de rechten meekopiëren. Dupliceer zonder rechten.");
  }

  const [rows, fileRows, ruleRows, allAutomations, grantRows, teamGrantRows] = await Promise.all([
    db.select().from(pages).where(inArray(pages.id, ids)),
    db.select().from(files).where(inArray(files.pageId, ids)),
    opts.permissions ? db.select().from(boardRules).where(inArray(boardRules.pageId, ids)) : Promise.resolve([]),
    withAutomations ? db.select().from(boardAutomations).where(inArray(boardAutomations.pageId, ids)) : Promise.resolve([]),
    opts.permissions ? db.select().from(pageGrants).where(eq(pageGrants.pageId, pageId)) : Promise.resolve([]),
    opts.permissions ? db.select().from(pageTeamGrants).where(eq(pageTeamGrants.pageId, pageId)) : Promise.resolve([]),
  ]);
  // De link van Teams en het adres en de sleutel van een webhook zijn alleen zichtbaar voor wie de automatisering mag
  // wijzigen (listAutomations). In de kopie ben jij de maker, dus zo'n automatisering gaat alleen dan mee.
  const linked = allAutomations.filter((a) => a.createdBy !== user.id && hasPrivateLink(a.actions));
  const skip = new Set<string>();
  for (const boardId of new Set(linked.map((a) => a.pageId))) {
    if (can.manage((await getPageAccess(user, boardId)).level)) continue;
    for (const a of linked) if (a.pageId === boardId) skip.add(a.id);
  }
  const automationRows = allAutomations.filter((a) => !skip.has(a.id));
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
      // Een kopie van een teamsjabloon is weer een gewone pagina: anders zie je hem nergens terug.
      content: remapJson(zonderTeamSjabloon(p.content), map),
      doc,
      searchText: p.searchText,
      createdBy: user.id,
      updatedBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
  });

  const root = copies[0];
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
    if (ruleRows.length) {
      await tx.insert(boardRules).values(ruleRows.map((r) => ({ ...r, pageId: map.get(r.pageId)!, updatedBy: user.id, updatedAt: now })));
    }
    if (grantRows.length) {
      // Wie het origineel gedeeld kreeg, krijgt de kopie ook, behalve jij zelf (de kopie is van jou).
      const others = grantRows.filter((g) => g.userId !== user.id);
      if (others.length) await tx.insert(pageGrants).values(others.map((g) => ({ pageId: root.id, userId: g.userId, level: g.level, grantedBy: user.id, createdAt: now })));
    }
    if (teamGrantRows.length) {
      await tx.insert(pageTeamGrants).values(teamGrantRows.map((g) => ({ pageId: root.id, spaceId: g.spaceId, level: g.level, grantedBy: user.id, createdAt: now })));
    }
    if (automationRows.length) {
      // De kopie draait met jouw rechten, en begint met een schoon logboek. Borden binnen de kopie wijzen naar de kopie.
      await tx.insert(boardAutomations).values(
        automationRows.map((a) => ({
          pageId: map.get(a.pageId)!,
          name: a.name,
          enabled: a.enabled,
          trigger: remapJson(a.trigger, map),
          conditions: remapJson(a.conditions, map),
          actions: remapJson(a.actions, map),
          level: a.level,
          createdBy: user.id,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }
  });

  return {
    id: root.id,
    title: root.title,
    spaceId: root.spaceId,
    parentId: root.parentId,
    count: copies.length,
    inPrivateSpace: place.fallback,
    automations: automationRows.length,
    rules: ruleRows.length,
    grants: grantRows.filter((g) => g.userId !== user.id).length,
  };
}
