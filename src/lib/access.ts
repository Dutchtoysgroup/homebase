import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, inArray, isNull, isNotNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, boardRules, directPageGrants, favorites, pageGrants, pageTeamGrants, pages, spaceMembers, spaces, users, type Page, type Space, type User } from "@/db/schema";
import { can, canMove, resolveAccess, type GrantLevel, type Level } from "./permissions";
import { groupOf, isBoard, NO_LIMITS, resolveBoardPerms, type BoardPerms, type BoardRule } from "./board-model";
import { API_BLOCKED_MESSAGE, viaApi } from "./api-scope";
import { teamSjabloonVan } from "./team-sjabloon-model";
import { t } from "./teksten";

export class AccessError extends Error {
  constructor(message = "Je hebt hier geen toegang toe.") {
    super(message);
  }
}

/** Een pagina zonder de (mogelijk grote) inhoud en zoekvelden. */
export type PageMeta = Omit<Page, "doc" | "docSv" | "searchText" | "searchVector" | "extraText">;

export type CurrentUser = Pick<User, "id" | "isAdmin" | "active" | "name" | "email">;

// ---------------------------------------------------------------------------
// Gebruikers en privé-ruimtes
// ---------------------------------------------------------------------------

/**
 * Adressen die bij dezelfde persoon horen (regel 4 van de overstap naar Microsoft), voor wie met twee adressen inlogt.
 * Uit de instelling EMAIL_ALIASSEN: groepen met een komma ertussen, adressen binnen een groep met `=`, bijvoorbeeld
 * "ann@bedrijf.example=ann@bureau.example". Leeg = geen aliassen.
 */
function emailGroepen(): string[][] {
  return (process.env.EMAIL_ALIASSEN ?? "")
    .split(",")
    .map((g) => g.split("=").map((a) => a.trim().toLowerCase()).filter(Boolean))
    .filter((g) => g.length > 1);
}

/** Het adres zelf plus de adressen die bij dezelfde persoon horen, in kleine letters; het adres zelf eerst. */
export function emailAliassen(email: string): string[] {
  const e = email.trim().toLowerCase();
  const groep = emailGroepen().find((g) => g.includes(e)) ?? [];
  return [e, ...groep.filter((a) => a !== e)];
}

/**
 * De start van een nieuw account (besluit 39 en 40): Notities zonder taken van borden (die staan in Mijn werk; aan te
 * zetten in Instellingen), en geen rondleiding met kaartjes: de lege Mijn werk is de rondleiding. Bestaande accounts
 * houden wat ze hadden.
 */
export const NIEUW_ACCOUNT = { showAssigned: false, tourDoneAt: sql`now()` };

/** Maakt of werkt een gebruiker bij na het inloggen, en zorgt dat hij een privé-ruimte heeft (R02). */
export async function upsertUserFromLogin(input: {
  entraOid: string | null;
  /** Account-id uit het platformdashboard (aanmelding via admin). */
  marketingId?: string | null;
  email: string;
  name: string;
  isAdmin?: boolean;
  /** Bij echt inloggen: de startchecklist geven als iemand hem nog niet heeft (src/lib/onboarding.ts). */
  onboarding?: boolean;
}): Promise<User> {
  const email = input.email.toLowerCase();
  // Adressen van testgebruikers (src/lib/test-users.ts) zijn nooit een login.
  if (email.endsWith("@homebase.test")) throw new AccessError("Met dit adres kun je niet inloggen.");
  // Eerst op de id van de route (Entra-object-id of Marketing-id), en anders op e-mail (zonder hoofdlettergevoel, en
  // met de vaste aliassen, zie EMAIL_ALIASSEN): zo krijgt een bestaand account zijn id erbij in plaats van een tweede
  // account. Testgebruikers (Bekijk als) koppelen nooit aan een login.
  const byEmail = async () => {
    const kandidaten = emailAliassen(email);
    const rows = await db
      .select()
      .from(users)
      .where(and(inArray(sql`lower(${users.email})`, kandidaten), eq(users.isTest, false)));
    // Het adres waarmee je inlogt gaat voor; anders het eerste alias in de vaste volgorde.
    return rows.sort((a, b) => kandidaten.indexOf(a.email.toLowerCase()) - kandidaten.indexOf(b.email.toLowerCase()))[0];
  };
  const existing =
    (input.entraOid ? await db.query.users.findFirst({ where: eq(users.entraOid, input.entraOid) }) : undefined) ??
    (input.marketingId ? await db.query.users.findFirst({ where: eq(users.marketingId, input.marketingId) }) : undefined) ??
    (await byEmail());

  let user: User;
  if (existing) {
    // Via een alias gevonden: het adres van het account laten staan (het andere adres hoort bij dezelfde persoon).
    const sameAddress = existing.email.toLowerCase() === email || !emailAliassen(email).includes(existing.email.toLowerCase());
    [user] = await db
      .update(users)
      .set({
        ...(sameAddress ? { email } : {}),
        name: input.name || existing.name,
        ...(input.marketingId ? { marketingId: input.marketingId } : {}),
        ...(input.entraOid ? { entraOid: input.entraOid } : {}),
        lastLoginAt: new Date(),
        ...(input.isAdmin === undefined ? {} : { isAdmin: input.isAdmin }),
      })
      .where(eq(users.id, existing.id))
      .returning();
  } else {
    [user] = await db
      .insert(users)
      .values({
        entraOid: input.entraOid, marketingId: input.marketingId ?? null, email, name: input.name || email, isAdmin: input.isAdmin ?? false, lastLoginAt: new Date(),
        ...NIEUW_ACCOUNT,
      })
      .returning();
    await (await import("./nieuw-account")).beginNieuwAccount(user.id);
  }
  await ensurePrivateSpace(user);
  // De eigen Notities: eenmalig klaarzetten. Dynamisch geïmporteerd om een import-kring te voorkomen.
  await (await import("./databases")).provisionWorkspace(user);
  // Sjabloonpagina's die nog leeg zijn (de werkplek van vóór de neutrale start) op de server vullen, zodat ze niet
  // afhangen van een browser die de pagina lang genoeg open houdt. Mislukt het, dan bij de eerste keer openen.
  await (await import("./api/content")).fillPendingTemplates(user).catch((e) => console.error("Sjablonen vullen mislukt", e));
  if (input.onboarding) {
    await (await import("./onboarding"))
      .ensureOnboarding({ id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin, active: user.active })
      .catch((e) => console.error("Startchecklist maken mislukt", e));
  }
  return user;
}

export async function ensurePrivateSpace(user: Pick<User, "id" | "name">): Promise<Space> {
  const found = await db.query.spaces.findFirst({ where: and(eq(spaces.kind, "private"), eq(spaces.ownerId, user.id)) });
  if (found) return found;
  // Geen welkomstpagina meer (besluit 40): Mijn werk is de ene plek waar je begint.
  const [space] = await db.insert(spaces).values({ kind: "private", name: "Privé", ownerId: user.id }).returning();
  return space;
}

export async function getUser(id: string): Promise<User | undefined> {
  return db.query.users.findFirst({ where: eq(users.id, id) });
}

/** Zelfde als getUser, maar binnen één serverweergave maar één keer per gebruiker opgevraagd. */
export const getUserCached = cache(getUser);

// ---------------------------------------------------------------------------
// Rechten
// ---------------------------------------------------------------------------

const toDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));
const toOptDate = (v: Date | string | null): Date | null => (v === null ? null : toDate(v));

type AccessChainRow = {
  id: string;
  space_id: string;
  parent_id: string | null;
  kind: Page["kind"];
  db_schema: unknown;
  props: unknown;
  title: string;
  icon: string | null;
  full_width: boolean;
  api_blocked: boolean;
  position: number;
  content: unknown;
  created_by: string;
  updated_by: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  deleted_at: Date | string | null;
  deleted_by: string | null;
  changed_at: Date | string;
  owner_id: string | null;
  archived_at: Date | string | null;
  archived_by: string | null;
  archived_from: string | null;
  stale_notified_at: Date | string | null;
  for_item_id: string | null;
  grant_level: GrantLevel | null;
  s_id: string | null;
  s_kind: Space["kind"] | null;
  s_name: string | null;
  s_icon: string | null;
  s_owner_id: string | null;
  s_created_at: Date | string | null;
  s_deleted_at: Date | string | null;
  s_deleted_by: string | null;
  s_deadline_mail: boolean | null;
  s_deadline_mail_days: number | null;
  s_api_blocked: boolean | null;
  membership_level: Level | null;
}

function rowToPageMeta(r: AccessChainRow): PageMeta {
  return {
    id: r.id,
    spaceId: r.space_id,
    parentId: r.parent_id,
    kind: r.kind,
    dbSchema: r.db_schema,
    props: r.props,
    title: r.title,
    icon: r.icon,
    fullWidth: r.full_width,
    apiBlocked: r.api_blocked,
    position: Number(r.position),
    content: r.content,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
    deletedAt: toOptDate(r.deleted_at),
    deletedBy: r.deleted_by,
    changedAt: toDate(r.changed_at),
    ownerId: r.owner_id,
    archivedAt: toOptDate(r.archived_at),
    archivedBy: r.archived_by,
    archivedFrom: r.archived_from,
    staleNotifiedAt: toOptDate(r.stale_notified_at),
    forItemId: r.for_item_id ?? null,
  };
}

/** Niveau op ruimteniveau, voor het maken van pagina's in de wortel van een ruimte. */
export async function getSpaceAccess(user: CurrentUser, spaceId: string) {
  const [row] = await db
    .select({ space: spaces, membership: spaceMembers.level })
    .from(spaces)
    .leftJoin(spaceMembers, and(eq(spaceMembers.spaceId, spaces.id), eq(spaceMembers.userId, user.id)))
    .where(eq(spaces.id, spaceId))
    .limit(1);
  const space = row?.space;
  if (!space) throw new AccessError("Deze ruimte bestaat niet.");
  if (space.deletedAt) throw new AccessError("Deze ruimte staat in de prullenbak. Zet hem eerst terug.");
  if (space.apiBlocked && viaApi()) throw new AccessError(API_BLOCKED_MESSAGE);
  const result = resolveAccess({
    user,
    space: { kind: space.kind, ownerId: space.ownerId },
    membership: row.membership ?? null,
    grants: [],
  });
  return { space, ...result };
}

export interface PageAccess {
  page: PageMeta;
  space: Space;
  /** Bovenliggende pagina's, van de wortel naar beneden (voor het kruimelpad). */
  ancestors: PageMeta[];
  level: Level;
  /** Toegang via de ruimte zelf (eigen privé-ruimte of lid), dus ook tot alle bovenliggende pagina's. */
  viaSpace: boolean;
  /** Alleen op de server, voor een item direct onder een bord in de wortel van dezelfde ruimte. */
  itemBoard?: { id: string; level: Level; perms: BoardPerms };
}

/**
 * Bepaalt wat de gebruiker met een pagina mag. Gooit AccessError als de gebruiker de pagina niet mag zien.
 * Beheerders krijgen hier niets extra's: zie regel 5 in permissions.ts.
 * Haalt keten, ruimte, lidmaatschap en gedeelde rechten in één enkele database-ronde op.
 */
export async function getPageAccess(user: CurrentUser, pageId: string): Promise<PageAccess> {
  const rows = await db.execute<AccessChainRow>(sql`
    WITH RECURSIVE chain AS (
      SELECT id, parent_id, 0 AS depth FROM pages WHERE id = ${pageId}
      UNION ALL
      SELECT p.id, p.parent_id, c.depth + 1 FROM pages p JOIN chain c ON p.id = c.parent_id WHERE c.depth < 100
    )
    SELECT
      p.id, p.space_id, p.parent_id, p.kind, p.db_schema, p.props, p.title, p.icon,
      p.full_width, p.api_blocked, p.position, p.content, p.created_by, p.updated_by,
      p.created_at, p.updated_at, p.deleted_at, p.deleted_by, p.changed_at,
      p.owner_id, p.archived_at, p.archived_by, p.archived_from, p.stale_notified_at, p.for_item_id,
      g.level AS grant_level,
      s.id AS s_id, s.kind AS s_kind, s.name AS s_name, s.icon AS s_icon,
      s.owner_id AS s_owner_id, s.created_at AS s_created_at, s.deleted_at AS s_deleted_at,
      s.deleted_by AS s_deleted_by, s.deadline_mail AS s_deadline_mail,
      s.deadline_mail_days AS s_deadline_mail_days, s.api_blocked AS s_api_blocked,
      sm.level AS membership_level
    FROM chain c
    JOIN pages p ON p.id = c.id
    LEFT JOIN LATERAL (SELECT e.level FROM effective_page_grants e WHERE e.page_id = p.id AND e.user_id = ${user.id}) g ON true
    LEFT JOIN spaces s ON s.id = p.space_id AND c.depth = 0
    LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = ${user.id} AND c.depth = 0
    ORDER BY c.depth`);
  if (!rows.length) throw new AccessError("Deze pagina bestaat niet.");
  const first = rows[0]!;
  if (!first.s_id || !first.s_kind || first.s_name === null) throw new AccessError("Deze pagina bestaat niet.");
  const space: Space = {
    id: first.s_id,
    kind: first.s_kind,
    name: first.s_name,
    icon: first.s_icon,
    ownerId: first.s_owner_id,
    createdAt: toDate(first.s_created_at!),
    deletedAt: toOptDate(first.s_deleted_at),
    deletedBy: first.s_deleted_by,
    deadlineMail: Boolean(first.s_deadline_mail),
    deadlineMailDays: Number(first.s_deadline_mail_days ?? 3),
    apiBlocked: Boolean(first.s_api_blocked),
  };
  if (space.deletedAt) throw new AccessError("Deze pagina hoort bij een ruimte in de prullenbak.");

  const chain = rows.map(rowToPageMeta);
  const page = chain[0]!;
  const grantRows = rows.filter((r) => r.grant_level !== null).map((r) => ({ pageId: r.id, level: r.grant_level! }));
  const membership = first.membership_level ?? null;

  // R32: afgeschermd voor de API en MCP. Pas na de leesrechten melden, zodat dit niet verraadt dat iets bestaat.
  const apiBlocked = viaApi() && (space.apiBlocked || chain.some((p) => p.apiBlocked));

  const spaceInput = { user, space: { kind: space.kind, ownerId: space.ownerId }, membership };
  const result = resolveAccess({ ...spaceInput, grants: grantRows.map((g) => g.level) });
  if (!can.read(result.level)) throw new AccessError();
  if (apiBlocked) throw new AccessError(API_BLOCKED_MESSAGE);
  const viaSpace = can.read(resolveAccess({ ...spaceInput, grants: [] }).level);

  // Een item op een bord (of een pagina daaronder): groepen kunnen afgeschermd zijn (src/lib/board-model.ts).
  let itemBoard: PageAccess["itemBoard"];
  const i = chain.findIndex((p, n) => p.kind === "row" && chain[n + 1]?.kind === "database" && isBoard(chain[n + 1].dbSchema));
  if (i >= 0) {
    const board = chain[i + 1]!;
    const boardIds = new Set(chain.slice(i + 1).map((p) => p.id));
    const boardLevel = resolveAccess({ ...spaceInput, grants: grantRows.filter((g) => boardIds.has(g.pageId)).map((g) => g.level) }).level;
    // Een genest bord kan zelf onder een afgeschermd item hangen. Controleer
    // het dan apart. Een deling op het item telt nooit mee voor het bord.
    const rootBoard = i === 0 && !board.parentId && page.spaceId === board.spaceId;
    let perms = NO_LIMITS;
    if (!can.manage(boardLevel)) {
      perms = resolveBoardPerms(await loadBoardRules(board.id, rootBoard ? undefined : "group"), user.id, false);
      const group = groupOf(board.dbSchema as never, chain[i]!.props as never);
      if (group && perms.hiddenGroups.has(group)) throw new AccessError();
      if (group && perms.readOnlyGroups.has(group) && can.edit(result.level)) result.level = "comment";
    }
    if (rootBoard) itemBoard = { id: board.id, level: boardLevel, perms };
  }

  return { page, space, ancestors: chain.slice(1).reverse(), ...result, viaSpace, ...(itemBoard && { itemBoard }) };
}

/**
 * Rechten voor een lijst pagina-id's in één SQL-ronde (plus hooguit één query voor bordregels).
 * Gebruikt door meldingen, verwijzingen en zoeken om N×getPageAccess te vermijden.
 */
export async function batchPageAccess(user: CurrentUser, pageIds: string[]): Promise<Map<string, Level>> {
  return (await resolvePageBatch(user, pageIds)).levels;
}

/** Bij een gedeelde subpagina zijn de titels hoger in het kruimelpad soms privé.
 * Controleer die samen. Met toegang via de ruimte zijn geen extra aanvragen nodig. */
export async function breadcrumbPages(user: CurrentUser, { ancestors, viaSpace }: PageAccess) {
  const allowed = viaSpace ? null : await batchPageAccess(user, ancestors.map(p => p.id)).catch(() => new Map<string, Level>());
  return ancestors.map(({ id, title }) => {
    const visible = allowed === null || allowed.has(id);
    return { id, title: visible ? title : "", visible };
  });
}

/** Alleen voor het bepalen van kolom- en groepsrechten op de server. Gebruik het schema
 * uit dezelfde query als de rechtencheck. Geef nooit een schema van een geweigerde pagina
 * of een bovenliggende database mee. */
export async function batchDatabaseAccess(user: CurrentUser, ids: string[], activeOnly = false) {
  const { levels, byId } = await resolvePageBatch(user, ids, activeOnly ? "activeDatabases" : "databases");
  const allowed = new Map<string, { level: Level; dbSchema: unknown; title?: string }>();
  for (const [id, level] of levels) {
    const root = byId.get(id);
    if (root?.kind === "database" && root.db_schema) allowed.set(id, { level, dbSchema: root.db_schema, title: root.title });
  }
  return allowed;
}

/** Voor actiepunten zijn de titel en eigenschappen van de toegestane items
 * nodig. Lees dezelfde versie waarop de groepsrechten zijn toegepast. */
export async function visibleTaskRows(user: CurrentUser, ids: string[]) {
  const { levels, byId } = await resolvePageBatch(user, ids, "tasks");
  const items = new Map<string, { title: string; props: unknown; parentId: string; editable: boolean }>();
  for (const [id, level] of levels) {
    const r = byId.get(id);
    if (r?.parent_id && r.title != null) {
      items.set(id, { title: r.title, props: r.props, parentId: r.parent_id, editable: can.edit(level) });
    }
  }
  return items;
}

async function resolvePageBatch(user: CurrentUser, pageIds: string[], mode: "levels" | "databases" | "activeDatabases" | "tasks" = "levels") {
  const tasks = mode === "tasks";
  const activeDatabases = mode === "activeDatabases";
  const unique = [...new Set(pageIds)];
  const levels = new Map<string, Level>();

  type BatchRow = {
    requested: boolean;
    title?: string;
    id: string;
    parent_id: string | null;
    kind: PageMeta["kind"];
    db_schema: unknown;
    props: unknown;
    api_blocked: boolean;
    grant_level: GrantLevel | null;
    s_kind: Space["kind"] | null;
    s_owner_id: string | null;
    s_deleted_at: Date | string | null;
    s_api_blocked: boolean | null;
    membership_level: Level | null;
  };
  const byId = new Map<string, BatchRow>();
  if (!unique.length || !user.active) return { levels, byId };
  // Veel meldingen en zoekresultaten hebben hetzelfde bovenliggende bord.
  // Doorloop per diepte alleen unieke pagina's en stuur elk schema één keer mee.
  const rows = await db.execute<BatchRow>(sql`
    WITH RECURSIVE chain AS (
      SELECT p.id, p.parent_id, 0 AS depth FROM app_homebase.pages p
       WHERE p.id IN (${sql.join(unique.map((id) => sql`${id}::uuid`), sql`, `)})
         ${tasks ? sql`AND p.kind = 'row' AND p.deleted_at IS NULL` : sql``}
         ${activeDatabases ? sql`AND p.kind = 'database' AND p.deleted_at IS NULL` : sql``}
      UNION
      SELECT p.id, p.parent_id, c.depth + 1
        FROM app_homebase.pages p JOIN chain c ON p.id = c.parent_id
       WHERE c.depth < 100
    ), needed AS (
      SELECT id, bool_or(depth = 0) AS requested, bool_or(depth > 0) AS ancestor FROM chain GROUP BY id
    )
    SELECT n.requested, p.id, p.parent_id, p.kind, p.api_blocked,
           ${tasks || activeDatabases ? sql`CASE WHEN n.requested THEN p.title END AS title,` : sql``}
           -- Voor groepsrechten telt alleen een bord boven een item. Ook als
           -- iemand dat bord én een van zijn items tegelijk opvraagt.
           CASE WHEN p.kind = 'database' AND (n.ancestor OR ${mode === "databases" || activeDatabases}) THEN p.db_schema END AS db_schema,
           CASE WHEN p.kind = 'row' THEN p.props END AS props,
           g.level AS grant_level,
           s.kind AS s_kind, s.owner_id AS s_owner_id, s.deleted_at AS s_deleted_at, s.api_blocked AS s_api_blocked,
           sm.level AS membership_level
      FROM needed n JOIN app_homebase.pages p ON p.id = n.id
      LEFT JOIN app_homebase.effective_page_grants g ON g.page_id = p.id AND g.user_id = ${user.id}
      LEFT JOIN app_homebase.spaces s ON n.requested AND s.id = p.space_id
      LEFT JOIN app_homebase.space_members sm ON n.requested AND sm.space_id = p.space_id AND sm.user_id = ${user.id}
     ORDER BY p.id`);
  for (const r of rows) byId.set(r.id, r);

  const pendingBoardChecks: { rootId: string; boardId: string; boardSchema: unknown; rowProps: unknown; level: Level }[] = [];
  const api = viaApi();

  for (const [rootId, first] of byId) {
    if (!first.requested || !first.s_kind || first.s_deleted_at) continue;
    // Net als getPageAccess: hooguit 100 ouders, ook als er meer in de set zitten.
    const chain = [first];
    let parentId = first.parent_id;
    while (parentId && chain.length <= 100) {
      const parent = byId.get(parentId);
      if (!parent) break;
      chain.push(parent);
      parentId = parent.parent_id;
    }
    if (api && (first.s_api_blocked || chain.some((c) => c.api_blocked))) continue;
    const spaceInput = { user, space: { kind: first.s_kind, ownerId: first.s_owner_id }, membership: first.membership_level ?? null };
    const grants = chain.filter((c) => c.grant_level).map((c) => ({ pageId: c.id, level: c.grant_level! }));
    const res = resolveAccess({ ...spaceInput, grants: grants.map((g) => g.level) });
    if (!can.read(res.level)) continue;

    const i = chain.findIndex((p, n) => p.kind === "row" && chain[n + 1]?.kind === "database" && isBoard(chain[n + 1].db_schema));
    if (i >= 0) {
      const board = chain[i + 1];
      const boardIds = new Set(chain.slice(i + 1).map((p) => p.id));
      const boardLevel = resolveAccess({ ...spaceInput, grants: grants.filter((g) => boardIds.has(g.pageId)).map((g) => g.level) }).level;
      if (!can.manage(boardLevel)) {
        pendingBoardChecks.push({ rootId, boardId: board.id, boardSchema: board.db_schema, rowProps: chain[i].props, level: res.level });
        continue;
      }
    }
    levels.set(rootId, res.level);
  }

  if (pendingBoardChecks.length) {
    const boardIds = [...new Set(pendingBoardChecks.map((p) => p.boardId))];
    const ruleRows = await db
      .select({ pageId: boardRules.pageId, targetType: boardRules.targetType, targetId: boardRules.targetId, viewers: boardRules.viewers, editors: boardRules.editors })
      .from(boardRules)
      .where(and(inArray(boardRules.pageId, boardIds), eq(boardRules.targetType, "group")));
    const rulesByBoard = new Map<string, BoardRule[]>();
    for (const r of ruleRows) {
      const list = rulesByBoard.get(r.pageId) ?? [];
      list.push({ targetType: r.targetType, targetId: r.targetId, viewers: r.viewers ?? null, editors: r.editors ?? null });
      rulesByBoard.set(r.pageId, list);
    }
    const byBoard = new Map(boardIds.map(id => [id, resolveBoardPerms(rulesByBoard.get(id) ?? [], user.id, false)]));
    for (const item of pendingBoardChecks) {
      const perms = byBoard.get(item.boardId)!;
      const group = groupOf(item.boardSchema as never, item.rowProps as never);
      if (group && perms.hiddenGroups.has(group)) continue;
      levels.set(item.rootId, group && perms.readOnlyGroups.has(group) && can.edit(item.level) ? "comment" : item.level);
    }
  }

  return { levels, byId };
}

/** Rechtenregels van een bord, eventueel alleen voor kolommen of groepen. */
export async function loadBoardRules(boardId: string, targetType?: BoardRule["targetType"]): Promise<BoardRule[]> {
  const rows = await db
    .select({ targetType: boardRules.targetType, targetId: boardRules.targetId, viewers: boardRules.viewers, editors: boardRules.editors })
    .from(boardRules)
    .where(targetType ? and(eq(boardRules.pageId, boardId), eq(boardRules.targetType, targetType)) : eq(boardRules.pageId, boardId));
  return rows.map((r) => ({ ...r, viewers: r.viewers ?? null, editors: r.editors ?? null }));
}

/**
 * Zelfde als getPageAccess, maar binnen één weergave van een scherm maar één keer per pagina uitgerekend (de pagina,
 * de inhoud, de database en het kruimelpad vragen het allemaal). Alleen voor lezen; buiten een serverweergave
 * (API, serveracties) rekent hij gewoon elke keer opnieuw.
 */
export const getPageAccessCached = cache(getPageAccess);

export async function requirePageLevel(user: CurrentUser, pageId: string, check: (l: Level) => boolean) {
  const access = await getPageAccess(user, pageId);
  if (!check(access.level)) throw new AccessError("Je mag deze pagina niet aanpassen.");
  // Wat in de prullenbak staat (of onder een pagina in de prullenbak hangt) is alleen terug te zetten, niet te bewerken.
  if (access.page.deletedAt || access.ancestors.some((a) => a.deletedAt)) {
    throw new AccessError("Deze pagina staat in de prullenbak. Zet hem eerst terug.");
  }
  return access;
}

// ---------------------------------------------------------------------------
// Zijbalk
// ---------------------------------------------------------------------------

export type TreePage = Pick<Page, "id" | "title" | "icon" | "parentId" | "position" | "kind"> & {
  /** Database die een bord is (eigen icoon in de zijbalk). */
  board: boolean;
  /** Pagina die als dashboard bij Borden staat: in de bordenlijst, niet in de paginaboom. */
  dashboard: boolean;
  /** Gearchiveerd bord (R40): niet in de bordenlijst van de zijbalk. */
  archived: boolean;
};
export interface SidebarSpace {
  space: Space;
  level: Level;
  pages: TreePage[];
}

/** Hoort deze pagina als item bij iemands eigen Notities, To Do of Kalender en taken? */
export const personalListSql = sql<boolean>`exists (select 1 from ${users} u where ${pages.parentId} in (u.notes_page_id, u.todo_page_id, u.calendar_page_id))`;

/** Is deze pagina een bord? (database met `board` in het schema) */
const isBoardSql = sql<boolean>`(${pages.dbSchema} -> 'board') IS NOT NULL`;
/** Pagina die als dashboard bij Borden staat (1.59): een gewone pagina met de markering in content. */
const isDashboardSql = sql<boolean>`coalesce(${pages.kind} = 'page' AND ${pages.content} ? 'dashboard', false)`;
/**
 * Een teamsjabloon (src/lib/team-sjablonen.ts) is een gewone pagina die je in de galerij vindt, en niet in de zijbalk,
 * zoeken, verwijzingen of keuzelijsten met pagina's. Zet dit bij elke lijst van pagina's.
 */
export const geenTeamSjabloon = sql`NOT coalesce(${pages.content} ? 'teamsjabloon', false)`;
const treeColumns = { id: pages.id, title: pages.title, icon: pages.icon, parentId: pages.parentId, position: pages.position, kind: pages.kind, board: isBoardSql, dashboard: isDashboardSql, archived: sql<boolean>`${pages.archivedAt} IS NOT NULL` };

async function sidebarSpaces(userId: string) {
  const memberships = await db
    .select({ space: spaces, level: spaceMembers.level })
    .from(spaces)
    .leftJoin(spaceMembers, and(eq(spaces.id, spaceMembers.spaceId), eq(spaceMembers.userId, userId)))
    .where(or(
      and(eq(spaces.kind, "private"), eq(spaces.ownerId, userId)),
      and(isNotNull(spaceMembers.userId), isNull(spaces.deletedAt)),
    ))
    .orderBy(asc(spaces.name));
  const own = memberships.find(({ space }) => space.kind === "private" && space.ownerId === userId)?.space;
  const teams = memberships.filter(({ space, level }) => level !== null && !space.deletedAt);
  return { own, teams };
}

/** Vier parallelle queries, één keer per verzoek voor de layout, pagina en startpagina. */
export const getSidebar = cache(async (user: CurrentUser) => sidebarFor(user.id));

const sidebarFor = cache(async (userId: string) => {
  const [{ own, teams }, shared, favs, allPages] = await Promise.all([
    sidebarSpaces(userId),
    // Pagina's die met mij gedeeld zijn in ruimtes waar ik zelf geen toegang toe heb. Notities uit een gedeelde
    // lijst horen hier niet bij: een lijst is één regel (src/lib/lijst-delen.ts).
    db
      .select({ ...treeColumns, level: directPageGrants.level, spaceId: pages.spaceId, note: sql<boolean>`${pages.kind} = 'row' AND ${personalListSql}` })
      .from(directPageGrants)
      .innerJoin(pages, eq(pages.id, directPageGrants.pageId))
      .where(and(eq(directPageGrants.userId, userId), isNull(pages.deletedAt)))
      .orderBy(asc(pages.title)),
    db
      .select(treeColumns)
      .from(favorites)
      .innerJoin(pages, eq(pages.id, favorites.pageId))
      .where(and(eq(favorites.userId, userId), isNull(pages.deletedAt)))
      .orderBy(asc(favorites.createdAt)),
    // Alle niet-rij pagina's van eigen privé-ruimte + teamruimtes in dezelfde eerste ronde.
    db
      .select({ ...treeColumns, spaceId: pages.spaceId })
      .from(pages)
      .where(
        and(
          isNull(pages.deletedAt),
          ne(pages.kind, "row"),
          geenTeamSjabloon,
          sql`(${pages.spaceId} IN (SELECT id FROM app_homebase.spaces WHERE kind = 'private' AND owner_id = ${userId}::uuid AND deleted_at IS NULL) OR ${pages.spaceId} IN (SELECT space_id FROM app_homebase.space_members WHERE user_id = ${userId}::uuid))`,
        ),
      )
      .orderBy(asc(pages.position), asc(pages.createdAt)),
  ]);

  const spaceIds = [own?.id, ...teams.map((t) => t.space.id)].filter(Boolean) as string[];
  const memberSpaceIds = new Set(spaceIds);
  const pagesBySpace = new Map<string, TreePage[]>();
  for (const { spaceId, ...p } of allPages) {
    if (!memberSpaceIds.has(spaceId)) continue;
    let list = pagesBySpace.get(spaceId);
    if (!list) pagesBySpace.set(spaceId, (list = []));
    list.push(p);
  }
  const pagesOf = (spaceId: string): TreePage[] => pagesBySpace.get(spaceId) ?? [];

  return {
    privateSpace: own ? ({ space: own, level: "full", pages: pagesOf(own.id) } satisfies SidebarSpace) : null,
    teamSpaces: teams.map((t) => ({ space: t.space, level: t.level as Level, pages: pagesOf(t.space.id) }) satisfies SidebarSpace),
    sharedWithMe: shared.filter((s) => !memberSpaceIds.has(s.spaceId)),
    favorites: favs,
  };
});

/**
 * Recent bewerkte pagina's (geen databaserijen) in de ruimtes waar ik bij kan en in pagina's die met mij gedeeld
 * zijn, voor het overzicht. Met wie het het laatst aanpaste. Wat Homebase voor een nieuw account klaarzette, telt pas mee
 * als je het zelf opende (`paginas` in nieuw-account.ts): anders staat er werk dat je nooit zag.
 */
export async function recentPages(sidebar: Awaited<ReturnType<typeof getSidebar>>, limit = 8) {
  const spaceIds = [sidebar.privateSpace?.space.id, ...sidebar.teamSpaces.map((t) => t.space.id)].filter(Boolean) as string[];
  const sharedIds = sidebar.sharedWithMe.map((p) => p.id);
  if (!spaceIds.length && !sharedIds.length) return [];
  const spaceName = new Map<string, string>([
    ...(sidebar.privateSpace ? [[sidebar.privateSpace.space.id, "Privé"] as [string, string]] : []),
    ...sidebar.teamSpaces.map((t) => [t.space.id, t.space.name] as [string, string]),
  ]);
  const where = [
    ...(spaceIds.length ? [inArray(pages.spaceId, spaceIds)] : []),
    ...(sharedIds.length ? [inArray(pages.id, sharedIds)] : []),
  ];
  const ik = sidebar.privateSpace?.space.ownerId;
  const nietGeopend = ik
    ? sql`NOT EXISTS (SELECT 1 FROM ${appSettings} n WHERE n.key = ${`nieuw:${ik}`} AND n.value -> 'paginas' ? ${pages.id}::text)`
    : undefined;
  const rows = await db
    .select({ id: pages.id, title: pages.title, icon: pages.icon, kind: pages.kind, board: isBoardSql, spaceId: pages.spaceId, updatedAt: pages.updatedAt, editor: users.name })
    .from(pages)
    .leftJoin(users, eq(users.id, pages.updatedBy))
    .where(and(isNull(pages.deletedAt), ne(pages.kind, "row"), geenTeamSjabloon, nietGeopend, where.length > 1 ? sql`(${where[0]} OR ${where[1]})` : where[0]))
    .orderBy(desc(pages.updatedAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, spaceName: spaceName.get(r.spaceId) ?? "Gedeeld met mij" }));
}

// ---------------------------------------------------------------------------
// Pagina's maken, aanpassen, verwijderen, verplaatsen
// ---------------------------------------------------------------------------

async function nextPosition(spaceId: string, parentId: string | null) {
  const [row] = await db
    .select({ max: sql<number | null>`max(${pages.position})` })
    .from(pages)
    .where(and(eq(pages.spaceId, spaceId), parentId ? eq(pages.parentId, parentId) : isNull(pages.parentId)));
  return (row?.max ?? 0) + 1;
}

/** Een teamsjabloon staat nergens in een lijst: wat eronder hangt, zou je kwijt zijn. */
export function nietOnderSjabloon(parent: Pick<PageMeta, "content">) {
  if (teamSjabloonVan(parent.content)) throw new AccessError(t("teamsjabloon.nietsEronder"));
}

export async function createPage(user: CurrentUser, target: { spaceId?: string; parentId?: string | null; title?: string }) {
  let spaceId: string;
  let parentId: string | null = null;
  if (target.parentId) {
    const parent = await requirePageLevel(user, target.parentId, can.edit);
    if (parent.page.kind === "database") throw new AccessError("Voeg in een bord een item toe in plaats van een subpagina.");
    nietOnderSjabloon(parent.page);
    spaceId = parent.space.id;
    parentId = parent.page.id;
  } else if (target.spaceId) {
    const access = await getSpaceAccess(user, target.spaceId);
    if (!can.edit(access.level)) throw new AccessError("Je mag in deze ruimte geen pagina's maken.");
    spaceId = access.space.id;
  } else {
    throw new AccessError("Geef aan waar de pagina moet komen.");
  }
  const [page] = await db
    .insert(pages)
    .values({ spaceId, parentId, title: target.title ?? "", createdBy: user.id, updatedBy: user.id, position: await nextPosition(spaceId, parentId) })
    .returning({ id: pages.id, spaceId: pages.spaceId, parentId: pages.parentId, title: pages.title });
  return page;
}

export async function setFullWidth(user: CurrentUser, pageId: string, fullWidth: boolean) {
  await requirePageLevel(user, pageId, can.edit);
  await db.update(pages).set({ fullWidth }).where(eq(pages.id, pageId));
}

/** Emoji-icoon van een pagina (of null om het weg te halen). */
export async function setPageIcon(user: CurrentUser, pageId: string, icon: string | null) {
  await requirePageLevel(user, pageId, can.edit);
  const clean = icon?.trim() || null;
  // Eén emoji (eventueel met huidskleur of samenvoeging): kort, en geen letters of cijfers.
  if (clean && (clean.length > 16 || /[\p{L}\p{N}<>]/u.test(clean))) throw new AccessError("Kies een emoji als icoon.");
  await db.update(pages).set({ icon: clean, updatedBy: user.id, updatedAt: new Date() }).where(eq(pages.id, pageId));
}

export async function renamePage(user: CurrentUser, pageId: string, title: string) {
  await requirePageLevel(user, pageId, can.edit);
  await db
    .update(pages)
    .set({ title: title.trim().slice(0, 300), updatedBy: user.id, updatedAt: new Date() })
    .where(eq(pages.id, pageId));
}

// Houd ook bij grote borden de hele boom in PostgreSQL. Rechten op de wortel
// controleert de aanroeper (pagina's en borditems hebben verschillende regels).
function pageTree(pageId: string) {
  return sql`
    WITH RECURSIVE tree AS (
      SELECT id, deleted_at FROM ${pages} WHERE id = ${pageId}
      UNION ALL
      SELECT p.id, p.deleted_at FROM ${pages} p JOIN tree t ON p.parent_id = t.id
    )`;
}

export async function trashTree(pageId: string, userId: string) {
  // Houd de milliseconde van deze actie apart van eerder verwijderde subpagina's.
  await db.execute(sql`
    ${pageTree(pageId)}
    UPDATE ${pages} SET deleted_by = ${userId}, deleted_at = greatest(
      ${new Date().toISOString()}::timestamptz,
      (SELECT date_trunc('milliseconds', max(deleted_at)) + interval '1 millisecond' FROM tree)
    )
    WHERE id IN (SELECT id FROM tree) AND deleted_at IS NULL
  `);
}

export async function restoreTree(pageId: string, deletedAt: Date) {
  await db.execute(sql`
    ${pageTree(pageId)}
    UPDATE ${pages} SET deleted_at = NULL, deleted_by = NULL
    WHERE id IN (SELECT id FROM tree) AND deleted_at = ${deletedAt.toISOString()}::timestamptz
  `);
}

/** Naar de prullenbak (R63), inclusief subpagina's. */
export async function trashPage(user: CurrentUser, pageId: string) {
  await requirePageLevel(user, pageId, can.manage);
  await trashTree(pageId, user.id);
}

export async function restorePage(user: CurrentUser, pageId: string) {
  const access = await getPageAccess(user, pageId);
  if (!can.manage(access.level)) throw new AccessError();
  const deletedAt = access.page.deletedAt;
  if (!deletedAt) return;
  // Alleen terugzetten wat in dezelfde actie is verwijderd.
  await restoreTree(pageId, deletedAt);
  // Staat de bovenliggende pagina nog in de prullenbak, dan komt deze pagina in de wortel van de ruimte.
  const parent = access.ancestors.at(-1);
  if (parent?.deletedAt) await db.update(pages).set({ parentId: null }).where(eq(pages.id, pageId));
}

/** Prullenbak: alleen de bovenste verwijderde pagina's die ik mag terugzetten. */
export async function listTrash(user: CurrentUser) {
  if (!user.active) return [];
  // Na 30 dagen definitief weg, inclusief geüploade bestanden. Mag de prullenbak nooit blokkeren.
  await (await import("./files")).purgeExpiredTrash().catch((e) => console.error("Prullenbak opruimen mislukt", e));
  const rows = await db
    .select({ id: pages.id, title: pages.title, deletedAt: pages.deletedAt, parentId: pages.parentId, spaceId: pages.spaceId })
    .from(pages)
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    // Pagina's van een verwijderde teamruimte komen terug met de ruimte zelf (zie listTrashedSpaces).
    .where(and(isNotNull(pages.deletedAt), isNull(spaces.deletedAt)))
    .orderBy(desc(pages.deletedAt))
    .limit(500);
  const removed = new Map(rows.map(r => [r.id, r.deletedAt!.getTime()]));
  const roots = rows.filter(r => !r.parentId || removed.get(r.parentId) !== r.deletedAt!.getTime());
  // Eén controle voor alle bovenste pagina's, inclusief overgeërfde rechten en API-afscherming.
  const levels = await batchPageAccess(user, roots.map(r => r.id));
  return roots.filter(r => can.manage(levels.get(r.id) ?? "none"));
}

/** Een pagina met subpagina's verplaatsen, ook naar een andere ruimte (R52). */
export async function movePage(user: CurrentUser, pageId: string, target: { spaceId?: string; parentId?: string | null }) {
  const source = await requirePageLevel(user, pageId, can.manage);
  if (source.page.kind === "row") throw new AccessError("Een item blijft in zijn bord.");
  const sjabloon = teamSjabloonVan(source.page.content);
  let targetSpaceId: string;
  let targetLevel: Level;
  let isDescendant = false;
  if (target.parentId) {
    const t = await getPageAccess(user, target.parentId);
    if (t.page.kind !== "page") throw new AccessError("Je kunt een pagina niet in een bord of item zetten.");
    nietOnderSjabloon(t.page);
    targetSpaceId = t.space.id;
    targetLevel = t.level;
    // getPageAccess heeft het pad al tot 100 niveaus opgehaald.
    isDescendant = t.page.id === source.page.id || t.ancestors.some(p => p.id === source.page.id);
    if (!isDescendant && t.ancestors.length >= 100) {
      const [match] = await db.execute(sql`${pageTree(pageId)} SELECT 1 FROM tree WHERE id = ${target.parentId} LIMIT 1`);
      isDescendant = !!match;
    }
  } else if (target.spaceId) {
    const t = await getSpaceAccess(user, target.spaceId);
    targetSpaceId = t.space.id;
    targetLevel = t.level;
  } else throw new AccessError("Geef aan waar de pagina heen moet.");

  // Een sjabloon hoort bovenaan een team: daar zoekt de galerij hem.
  if (sjabloon && (target.parentId || (await getSpaceAccess(user, targetSpaceId)).space.kind !== "team")) throw new AccessError(t("teamsjabloon.verplaatsen"));
  if (!canMove({ pageLevel: source.level, targetLevel, targetIsDescendant: isDescendant })) {
    throw new AccessError(isDescendant ? "Een pagina kan niet onder zijn eigen subpagina." : "Je mag de pagina niet daarheen verplaatsen.");
  }
  const position = await nextPosition(targetSpaceId, target.parentId ?? null);
  await db.transaction(async (tx) => {
    await tx
      .update(pages)
      .set({ parentId: target.parentId ?? null, position, updatedBy: user.id, updatedAt: new Date() })
      .where(eq(pages.id, pageId));
    if (targetSpaceId !== source.space.id) {
      await tx.execute(sql`${pageTree(pageId)} UPDATE ${pages} SET space_id = ${targetSpaceId} WHERE id IN (SELECT id FROM tree)`);
    }
  });
}

// ---------------------------------------------------------------------------
// Delen (R04) en favorieten (R71)
// ---------------------------------------------------------------------------

export async function sharePage(user: CurrentUser, pageId: string, targetUserId: string, level: GrantLevel) {
  await requirePageLevel(user, pageId, can.manage);
  const target = await getUser(targetUserId);
  if (!target?.active) throw new AccessError("Deze collega bestaat niet of is niet actief.");
  await db
    .insert(pageGrants)
    .values({ pageId, userId: targetUserId, level, grantedBy: user.id })
    .onConflictDoUpdate({ target: [pageGrants.pageId, pageGrants.userId], set: { level, grantedBy: user.id } });
  // Een notitie of to-do uit iemands eigen lijst: de melding opent hem in Notities & taken.
  const note = await isPersonalListItem(pageId);
  const { notify } = await import("./notifications");
  await notify({ userIds: [targetUserId], actor: user, kind: "share", pageId, details: { level, ...(note ? { note: true } : {}) } });
}

async function isPersonalListItem(pageId: string) {
  const [row] = await db.select({ note: personalListSql }).from(pages).where(and(eq(pages.id, pageId), eq(pages.kind, "row")));
  return Boolean(row?.note);
}

export async function unsharePage(user: CurrentUser, pageId: string, targetUserId: string) {
  await requirePageLevel(user, pageId, can.manage);
  await db.delete(pageGrants).where(and(eq(pageGrants.pageId, pageId), eq(pageGrants.userId, targetUserId)));
}

/**
 * Delen met een team (V2): alle leden van een gedeelde ruimte krijgen dit niveau, ook wie er later bij komt. Alleen
 * met een team waar je zelf lid van bent, en alleen als je de pagina mag delen. Een team in de prullenbak telt niet.
 * De leden (behalve jij) krijgen een melding.
 */
export async function sharePageWithTeam(user: CurrentUser, pageId: string, spaceId: string, level: GrantLevel) {
  const access = await requirePageLevel(user, pageId, can.manage);
  const [team] = await db
    .select({ id: spaces.id, kind: spaces.kind, deletedAt: spaces.deletedAt })
    .from(spaces)
    .innerJoin(spaceMembers, and(eq(spaceMembers.spaceId, spaces.id), eq(spaceMembers.userId, user.id)))
    .where(eq(spaces.id, spaceId));
  if (!team || team.kind !== "team" || team.deletedAt) throw new AccessError("Je kunt alleen delen met een team waar je zelf lid van bent.");
  if (access.space.id === spaceId) throw new AccessError("Deze pagina staat al in dit team.");
  const existing = await db.query.pageTeamGrants.findFirst({ where: and(eq(pageTeamGrants.pageId, pageId), eq(pageTeamGrants.spaceId, spaceId)) });
  await db
    .insert(pageTeamGrants)
    .values({ pageId, spaceId, level, grantedBy: user.id })
    .onConflictDoUpdate({ target: [pageTeamGrants.pageId, pageTeamGrants.spaceId], set: { level, grantedBy: user.id } });
  if (existing) return; // alleen het niveau veranderd: geen nieuwe melding
  const members = await db
    .select({ id: spaceMembers.userId })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(users.active, true)));
  const userIds = members.map((m) => m.id).filter((id) => id !== user.id);
  if (!userIds.length) return;
  const note = await isPersonalListItem(pageId);
  const { notify } = await import("./notifications");
  await notify({ userIds, actor: user, kind: "share", pageId, details: { level, team: spaceId, ...(note ? { note: true } : {}) } });
}

export async function unsharePageWithTeam(user: CurrentUser, pageId: string, spaceId: string) {
  await requirePageLevel(user, pageId, can.manage);
  await db.delete(pageTeamGrants).where(and(eq(pageTeamGrants.pageId, pageId), eq(pageTeamGrants.spaceId, spaceId)));
}

/** De teams waarmee een pagina gedeeld is. */
export async function listTeamGrants(pageId: string) {
  return db
    .select({ spaceId: spaces.id, name: spaces.name, icon: spaces.icon, level: pageTeamGrants.level })
    .from(pageTeamGrants)
    .innerJoin(spaces, eq(spaces.id, pageTeamGrants.spaceId))
    .where(and(eq(pageTeamGrants.pageId, pageId), isNull(spaces.deletedAt)))
    .orderBy(asc(spaces.name));
}

/** De teams waar je lid van bent: de keuzes om mee te delen. */
export async function myTeams(user: Pick<CurrentUser, "id">) {
  return db
    .select({ id: spaces.id, name: spaces.name, icon: spaces.icon })
    .from(spaceMembers)
    .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
    .where(and(eq(spaceMembers.userId, user.id), eq(spaces.kind, "team"), isNull(spaces.deletedAt)))
    .orderBy(asc(spaces.name));
}

/**
 * Met wie een pagina gedeeld is, en met wie nog niet: voor de knop Delen buiten de pagina zelf (zoals bij een notitie
 * op Notities & taken). Alleen voor wie mag delen.
 */
export async function pageSharing(user: CurrentUser, pageId: string) {
  const access = await requirePageLevel(user, pageId, can.manage);
  const [grants, colleagues, teamGrants, teams, viaLijst] = await Promise.all([
    listGrants(pageId),
    listColleagues(),
    listTeamGrants(pageId),
    myTeams(user),
    // Een notitie in een gedeelde lijst: laat ook zien wie hem via die lijst ziet.
    access.page.kind === "row" && access.space.kind === "private" ? import("./lijst-delen").then((m) => m.delingViaLijst(user, access.page)) : null,
  ]);
  const granted = new Set(grants.map((g) => g.userId));
  const sharedTeams = new Set(teamGrants.map((g) => g.spaceId));
  return {
    grants: grants.map((g) => ({ userId: g.userId, name: g.name, level: g.level })),
    colleagues: colleagues.filter((c) => c.id !== user.id && !granted.has(c.id)).map((c) => ({ id: c.id, name: c.name })),
    teamGrants: teamGrants.map((g) => ({ spaceId: g.spaceId, name: g.name, icon: g.icon, level: g.level })),
    teams: teams.filter((t) => !sharedTeams.has(t.id) && t.id !== access.space.id).map((t) => ({ id: t.id, name: t.name, icon: t.icon })),
    ...(viaLijst ? { viaLijst } : {}),
  };
}
export type PageSharing = Awaited<ReturnType<typeof pageSharing>>;

export interface PageSharePreview {
  count: number;
  userCount: number;
  grants: { userId: string; name: string }[];
  teamGrants: { name: string; icon: string | null }[];
}

/** Alleen de teller op een pagina en de zichtbare avatars op een bord.
 * Het deelpaneel haalt bij openen de actuele, volledige lijst op. */
export async function pageSharePreview({ page, level }: PageAccess): Promise<PageSharePreview | null> {
  if (!can.manage(level) || page.deletedAt) return null;
  const teams = sql`FROM page_team_grants g JOIN spaces s ON s.id = g.space_id
    WHERE g.page_id = ${page.id} AND s.deleted_at IS NULL`;
  const board = page.kind === "database" && isBoard(page.dbSchema);
  const [row] = await db.execute<Omit<PageSharePreview, "count"> & { teamCount: number }>(sql`
    SELECT (SELECT count(*)::int FROM page_grants WHERE page_id = ${page.id}) AS "userCount",
           (SELECT count(*)::int ${teams}) AS "teamCount"
           ${board ? sql`,
             ARRAY(SELECT json_build_object('userId', u.id, 'name', u.name)
                   FROM page_grants g JOIN users u ON u.id = g.user_id
                   WHERE g.page_id = ${page.id} ORDER BY u.name LIMIT 3) AS grants,
             ARRAY(SELECT json_build_object('name', s.name, 'icon', s.icon)
                   ${teams} ORDER BY s.name LIMIT 2) AS "teamGrants"` : sql``}
  `);
  const { userCount, teamCount, grants = [], teamGrants = [] } = row!;
  return { count: userCount + teamCount, userCount, grants, teamGrants };
}

export async function listGrants(pageId: string) {
  return db
    .select({ userId: users.id, name: users.name, email: users.email, level: pageGrants.level })
    .from(pageGrants)
    .innerJoin(users, eq(users.id, pageGrants.userId))
    .where(eq(pageGrants.pageId, pageId))
    .orderBy(asc(users.name));
}

export async function toggleFavorite(user: CurrentUser, pageId: string) {
  await getPageAccess(user, pageId);
  const deleted = await db
    .delete(favorites)
    .where(and(eq(favorites.userId, user.id), eq(favorites.pageId, pageId)))
    .returning();
  if (!deleted.length) await db.insert(favorites).values({ userId: user.id, pageId });
}

/** Wat het paginamenu in de zijbalk mag tonen, plus wie de pagina het laatst bewerkte en wanneer. */
export async function pageMenuInfo(user: CurrentUser, pageId: string) {
  const a = await getPageAccess(user, pageId);
  const trashed = Boolean(a.page.deletedAt || a.ancestors.some((p) => p.deletedAt));
  const [fav, editor] = await Promise.all([
    db.query.favorites.findFirst({ where: and(eq(favorites.userId, user.id), eq(favorites.pageId, pageId)) }),
    db.query.users.findFirst({ where: eq(users.id, a.page.updatedBy ?? a.page.createdBy), columns: { name: true } }),
  ]);
  return {
    kind: a.page.kind,
    level: a.level,
    canEdit: !trashed && can.edit(a.level),
    /** Verplaatsen en naar de prullenbak. */
    canManage: !trashed && can.manage(a.level),
    canDuplicate: !trashed && a.page.kind !== "row",
    isFavorite: Boolean(fav),
    updatedAt: a.page.updatedAt.toISOString(),
    updatedBy: editor?.name ?? null,
  };
}

export type PageMenuInfo = Awaited<ReturnType<typeof pageMenuInfo>>;

export async function listColleagues() {
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      // Afwezig tot en met (R39), alleen als die dag nog niet voorbij is.
      awayUntil: sql<string | null>`CASE WHEN ${users.awayUntil} >= (now() AT TIME ZONE 'Europe/Amsterdam')::date THEN ${users.awayUntil}::text END`,
    })
    .from(users)
    .where(eq(users.active, true))
    .orderBy(asc(users.name));
}

export async function childPages(pageId: string) {
  return db
    .select(treeColumns)
    .from(pages)
    .where(and(eq(pages.parentId, pageId), isNull(pages.deletedAt), ne(pages.kind, "row")))
    .orderBy(asc(pages.position), asc(pages.createdAt));
}

/**
 * Waar een pagina naartoe kan (R52): ruimtes en pagina's waar ik mag bewerken, zonder de pagina zelf en zijn
 * subpagina's. Pas opgevraagd als iemand "Verplaatsen" openklapt.
 */
export async function moveTargets(user: CurrentUser, pageId: string): Promise<{ value: string; label: string }[]> {
  const access = await getPageAccess(user, pageId);
  if (!can.manage(access.level)) throw new AccessError();
  const { own, teams } = await sidebarSpaces(user.id);
  const editable = [
    ...(own && !own.deletedAt ? [own] : []),
    ...teams.filter(t => t.level && can.edit(t.level)).map(t => t.space),
  ];
  if (!editable.length) return [];
  const targets = await db.select({
    id: pages.id, parentId: pages.parentId, spaceId: pages.spaceId, title: pages.title, kind: pages.kind,
  }).from(pages)
    .where(and(inArray(pages.spaceId, editable.map(s => s.id)), isNull(pages.deletedAt), ne(pages.kind, "row"), geenTeamSjabloon))
    .orderBy(asc(pages.position), asc(pages.createdAt));

  const bySpace = new Map<string, typeof targets>();
  for (const p of targets) {
    const list = bySpace.get(p.spaceId);
    if (list) list.push(p);
    else bySpace.set(p.spaceId, [p]);
  }

  const out: { value: string; label: string }[] = [];
  for (const space of editable) {
    out.push({ value: `space:${space.id}`, label: `${space.name} (bovenaan)` });
    const list = bySpace.get(space.id) ?? [];
    const ids = new Set(list.map(p => p.id));
    const children = new Map<string, string[]>();
    const depths = new Map<string, number>([[pageId, -1]]);
    for (const p of list) {
      if (p.id === pageId) continue;
      if (!p.parentId || !ids.has(p.parentId)) {
        depths.set(p.id, 0);
        continue;
      }
      const siblings = children.get(p.parentId);
      if (siblings) siblings.push(p.id);
      else children.set(p.parentId, [p.id]);
    }
    // Map bezoekt ook de zojuist toegevoegde kinderen. -1 sluit de
    // verplaatste tak uit, hoe diep die ook is. Inspringen stopt bij 50.
    for (const [id, depth] of depths) {
      for (const child of children.get(id) ?? []) {
        depths.set(child, depth < 0 ? -1 : Math.min(depth + 1, 50));
      }
    }
    for (const p of list) {
      const depth = depths.get(p.id) ?? 50;
      if (depth < 0 || p.kind !== "page") continue;
      out.push({ value: `page:${p.id}`, label: `${space.name} / ${"  ".repeat(depth)}${p.title || "Naamloos"}` });
    }
  }
  return out;
}

/** Iedereen die bij deze pagina (of dit bord) kan, jijzelf erbij, op naam. Alleen als je er zelf bij kunt. */
export async function boardPeople(user: CurrentUser, pageId: string): Promise<{ id: string; name: string }[]> {
  await getPageAccess(user, pageId);
  const rows = await db.execute<{ id: string; name: string }>(sql`SELECT id, name FROM users WHERE ${inPageAudience(pageId)} ORDER BY name LIMIT 1000`);
  return [...rows].map(({ id, name }) => ({ id, name }));
}

/**
 * Wie een pagina kan lezen: de eigenaar van de privé-ruimte of de leden van de gedeelde ruimte, plus iedereen met wie
 * de pagina (of een bovenliggende pagina) gedeeld is. Alleen actieve accounts. Voor @-vermelden en meldingen.
 */
export function inPageAudience(pageId: string, minimum: "read" | "edit" = "read") {
  // Bij bewerken telt alleen eigendom van een privéruimte of een
  // bewerkrecht op ten minste één niveau. Groepsregels staan hier los van.
  const edit = minimum === "edit";
  return sql`${users.active} AND ${users.id} IN (
    WITH RECURSIVE chain AS (
      SELECT id, parent_id, space_id, 0 AS depth FROM pages WHERE id = ${pageId}
      UNION ALL
      SELECT p.id, p.parent_id, p.space_id, c.depth + 1 FROM pages p JOIN chain c ON p.id = c.parent_id WHERE c.depth < 100
    ),
    target_space AS (
      SELECT s.id, s.kind, s.owner_id FROM chain c JOIN spaces s ON s.id = c.space_id WHERE c.depth = 0
    )
    SELECT owner_id AS id FROM target_space WHERE owner_id IS NOT NULL ${edit ? sql`AND kind = 'private'` : sql``}
    UNION ALL
    SELECT sm.user_id AS id FROM space_members sm JOIN target_space ts ON sm.space_id = ts.id WHERE ts.kind = 'team'
      ${edit ? sql`AND sm.level IN ('edit', 'full')` : sql``}
    UNION ALL
    SELECT e.user_id AS id FROM chain c CROSS JOIN LATERAL (
      SELECT user_id FROM effective_page_grants WHERE page_id = c.id
        ${edit ? sql`AND level IN ('edit', 'full')` : sql``}
    ) e
  )`;
}

export async function pageAudience(pageId: string): Promise<Set<string>> {
  const rows = await db.select({ id: users.id }).from(users).where(inPageAudience(pageId));
  return new Set(rows.map((u) => u.id));
}
