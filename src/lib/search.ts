import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { rowArchivedSql } from "./archive-sql";
import type { CurrentUser } from "./access";
import { firstOfType, isSubitemRow, notesViewOf, schemaForLevel, type DbSchema, type Props } from "./db-model";

export interface SearchHit {
  id: string;
  title: string;
  spaceName: string;
  spaceKind: "private" | "team";
  /** Bij een item: het bord waar het op staat (NAV-14), als je dat bord zelf ook kunt openen. Anders null. */
  boardTitle: string | null;
  /** page, database of row (een rij is een taak of item). */
  kind: string;
  /** Stukje tekst rond de treffer, met <b>…</b> om de gevonden woorden. Alleen tags <b> en </b>; de rest is ge-escaped. */
  snippet: string;
  updatedAt: Date;
}

/**
 * Maakt van vrije invoer een veilige tsquery: losse woorden, elk als voorvoegsel, alles moet voorkomen.
 * "draai dag" → "draai:* & dag:*"
 */
export function toPrefixQuery(input: string): string | null {
  const words = input
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
  if (!words.length) return null;
  return words.map((w) => `${w}:*`).join(" & ");
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Zoeken in titels en inhoud (R70). Alleen pagina's waar je normale toegang toe hebt: je eigen privé-ruimte,
 * je teamruimtes en wat met je gedeeld is (inclusief subpagina's). Ook beheerders zien niets van andermans privé-ruimte.
 */
export async function searchPages(user: CurrentUser, input: string, limit = 30, opts: { snippets?: boolean } = {}): Promise<SearchHit[]> {
  const q = input.trim().slice(0, 200);
  const tsq = toPrefixQuery(q);
  if (!tsq || !user.active) return [];
  const like = `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`;

  // Ctrl+K en keuzelijsten gebruiken de inhoud alleen om te zoeken.
  const snippet = opts.snippets === false ? sql`''::text` : sql`ts_headline('dutch', left(concat_ws(' ', nullif(h.search_text, ''), nullif(h.extra_text, '')), 5000), query.q,
               'StartSel=[[[, StopSel=]]], MaxWords=18, MinWords=6, MaxFragments=1')`;
  const rows = await db.execute<{
    id: string;
    title: string;
    parent_id: string | null;
    space_name: string;
    space_kind: "private" | "team";
    kind: string;
    snippet: string;
    guarded: boolean;
    updated_at: Date;
  }>(sql`
    WITH RECURSIVE granted AS (
      SELECT g.page_id AS id FROM effective_page_grants g WHERE g.user_id = ${user.id}
      UNION
      SELECT c.id FROM pages c JOIN granted gr ON c.parent_id = gr.id
    ),
    query AS (SELECT to_tsquery('dutch', ${tsq}) AS q),
    hits AS (
      SELECT p.id, p.title, p.parent_id, p.kind::text AS kind, s.name AS space_name, s.kind AS space_kind,
             p.updated_at, p.props, p.search_text, p.extra_text,
             ts_rank(p.search_vector, query.q) AS rank
      FROM pages p
      JOIN spaces s ON s.id = p.space_id
      CROSS JOIN query
      WHERE p.deleted_at IS NULL
        AND s.deleted_at IS NULL
        AND (
          (s.kind = 'private' AND s.owner_id = ${user.id})
          OR EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = s.id AND m.user_id = ${user.id})
          OR p.id IN (SELECT id FROM granted)
        )
        AND (p.search_vector @@ query.q OR p.title ILIKE ${like})
        -- Gearchiveerd (1.64): borden in het archief zoek je in het Archief, niet hier. Items: hieronder, na de LIMIT.
        AND NOT (p.kind = 'database' AND p.archived_at IS NOT NULL)
        -- Teamsjablonen vind je in de galerij.
        AND NOT coalesce(p.content ? 'teamsjabloon', false)
      ORDER BY rank DESC, p.updated_at DESC
      LIMIT ${limit + 10}
    )
    -- ts_headline (duur) alleen voor de uiteindelijke treffers, niet voor elke rij die aan de zoekvraag voldoet.
    SELECT h.id, h.title, h.parent_id, h.kind, h.space_name, h.space_kind, h.updated_at,
           ${snippet} AS snippet,
           EXISTS (SELECT 1 FROM board_rules WHERE target_type = 'group' AND viewers IS NOT NULL) AS guarded
    FROM hits h
    CROSS JOIN query
    WHERE CASE WHEN h.kind = 'row' THEN NOT coalesce((
      SELECT d.archived_at IS NOT NULL OR ${rowArchivedSql("h", "d")}
      FROM pages d WHERE d.id = h.parent_id AND d.kind = 'database'
    ), false) ELSE true END
    ORDER BY h.rank DESC, h.updated_at DESC
    LIMIT ${limit}`);

  // Onder een afgeschermde groep kan ook een gewone pagina hangen.
  // Controleer die rechten samen voor de overgebleven treffers.
  let visible: (typeof rows)[number][] = rows;
  const checkable = visible[0]?.guarded ? visible.filter((r) => r.kind === "row" || r.parent_id !== null) : [];
  if (checkable.length) {
    const { batchPageAccess } = await import("./access");
    const allowed = await batchPageAccess(user, checkable.map((r) => r.id));
    const checkSet = new Set(checkable.map((r) => r.id));
    visible = visible.filter((r) => !checkSet.has(r.id) || allowed.has(r.id));
  }

  // Een gedeelde notitie of to-do van een collega heet "Van Nikita", net als in de zijbalk en Notities (NAV-8).
  const { eigenarenVanLijsten, vanCollega } = await import("./gedeeld");
  const owners = await eigenarenVanLijsten(visible.flatMap((r) => (r.kind === "row" && r.space_kind === "private" && r.parent_id ? [r.parent_id] : [])));
  const sharedBy = (r: (typeof visible)[number]) => {
    const owner = r.kind === "row" && r.parent_id ? owners.get(r.parent_id) : undefined;
    return owner && owner.id !== user.id ? vanCollega(owner.name) : null;
  };

  const borden = await bordNamen(user, visible.flatMap((r) => (r.kind === "row" && r.parent_id && !owners.has(r.parent_id) ? [r.parent_id] : [])));

  return visible.map((r) => ({
    id: r.id,
    title: r.title,
    spaceName: sharedBy(r) ?? (r.space_kind === "private" ? "Privé" : r.space_name),
    spaceKind: r.space_kind,
    boardTitle: (r.kind === "row" && r.parent_id && borden.get(r.parent_id)) || null,
    kind: r.kind,
    // Eerst escapen, dan pas onze eigen markeringen omzetten naar <b>.
    snippet: escapeHtml(r.snippet ?? "").replaceAll("[[[", "<b>").replaceAll("]]]", "</b>"),
    updatedAt: new Date(r.updated_at),
  }));
}

/**
 * De namen van de borden waar gevonden items op staan. Met een item dat los met je gedeeld is, krijg je de naam van het bord
 * niet te zien: net als in het kruimelpad op die pagina. Je eigen notities en to-do's staan op geen bord.
 */
async function bordNamen(user: CurrentUser, ids: string[]): Promise<Map<string, string>> {
  const uniek = [...new Set(ids)];
  if (!uniek.length) return new Map();
  const { batchPageAccess } = await import("./access");
  const [rijen, mag] = await Promise.all([
    db.execute<{ id: string; title: string }>(sql`SELECT id, title FROM pages WHERE id IN (${sql.join(uniek.map((x) => sql`${x}::uuid`), sql`, `)}) AND (db_schema -> 'board') IS NOT NULL AND deleted_at IS NULL`),
    batchPageAccess(user, uniek),
  ]);
  return new Map(rijen.filter((r) => mag.has(r.id)).map((r) => [r.id, r.title || "Naamloos bord"]));
}

/** Bij een vermelding mogen alleen andere lezers en eigen teams met ten minste één andere lezer in de lijst. */
async function mentionPeople(user: CurrentUser, like: string, pageId?: string, anyone?: boolean) {
  const { getPageAccess, inPageAudience } = await import("./access");
  if (pageId) await getPageAccess(user, pageId);
  // Voor een actiepunt kan ook een collega zonder toegang eigenaar worden.
  // De notitie zelf blijft dan privé en er gaat geen melding uit.
  const scoped = pageId && !anyone;
  const rows = await db.execute<{ id: string; name: string; members: number | null }>(sql`
    WITH audience AS (
      SELECT id, name, email FROM users WHERE
        ${scoped ? sql`${inPageAudience(pageId)} AND id <> ${user.id}` : sql`active`}
    )
    (SELECT id, name, NULL::int AS members FROM audience
      WHERE name ILIKE ${like} OR email ILIKE ${like}
      ORDER BY name LIMIT 8)
    ${scoped ? sql`UNION ALL
    (SELECT s.id, s.name, count(DISTINCT o.user_id)::int AS members
       FROM spaces s
       JOIN space_members me ON me.space_id = s.id AND me.user_id = ${user.id}
       JOIN space_members o ON o.space_id = s.id AND o.user_id IN (SELECT id FROM audience)
      WHERE s.kind = 'team' AND s.deleted_at IS NULL AND s.name ILIKE ${like}
      GROUP BY s.id, s.name ORDER BY s.name LIMIT 4)
    ORDER BY name` : sql``}`);
  const people: { id: string; name: string }[] = [];
  const teams: { id: string; name: string; members: number }[] = [];
  for (const { id, name, members } of rows) {
    if (members === null) people.push({ id, name });
    else teams.push({ id, name, members });
  }
  return { people, teams };
}

export async function mentionTargets(user: CurrentUser, input: string, pageId?: string, opts: { anyone?: boolean } = {}) {
  const q = input.trim();
  const like = `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
  const [pagesFound, targets] = await Promise.all([
    q ? searchPages(user, q, 8, { snippets: false }) : [],
    mentionPeople(user, like, pageId, opts.anyone),
  ]);
  return {
    pages: pagesFound.map((p) => ({ id: p.id, title: p.title || "Naamloos", spaceName: p.spaceName, boardTitle: p.boardTitle, kind: p.kind })),
    ...targets,
  };
}

/** Wat een zoekresultaat is (4.10): pagina, bord, database, item, subitem, to-do of notitie. */
export type HitType = "page" | "board" | "database" | "item" | "subitem" | "todo" | "note";

export interface HitInfo {
  type: HitType;
  /** De status (items) of "Klaar" (afgevinkte to-do's), anders leeg. */
  status: { label: string; color: string } | null;
  /** Waar hij opent: een pagina, of het itempaneel voor items, to-do's en notities. */
  href: string;
}

/** Zoekresultaten aanvullen met hun soort en status, voor Ctrl+K en de zoekpagina. */
export async function describeHits(user: CurrentUser, hits: Pick<SearchHit, "id" | "kind">[]): Promise<Record<string, HitInfo>> {
  const out: Record<string, HitInfo> = {};
  const rowIds = hits.filter((h) => h.kind === "row").map((h) => h.id);
  const [rows, own] = await Promise.all([
    rowIds.length
      ? db.execute<{ id: string; parent_id: string | null; props: Props | null }>(sql`SELECT id, parent_id, props FROM pages WHERE id IN (${sql.join(rowIds.map((x) => sql`${x}::uuid`), sql`, `)})`)
      : Promise.resolve([]),
    rowIds.length ? import("./personal").then((m) => m.personalDatabases(user)) : null,
  ]);
  const dbIds = [...new Set([...hits.filter((h) => h.kind === "database").map((h) => h.id), ...rows.map((r) => r.parent_id).filter((x): x is string => Boolean(x))])];
  const schemas = new Map<string, DbSchema>();
  if (dbIds.length) {
    // Zonder item is alleen het onderscheid tussen een bord en een database nodig.
    const fields = rowIds.length ? sql`db_schema` : sql`jsonb_build_object('board', db_schema -> 'board')`;
    const found = await db.execute<{ id: string; db_schema: DbSchema | null }>(sql`SELECT id, ${fields} AS db_schema FROM pages WHERE id IN (${sql.join(dbIds.map((x) => sql`${x}::uuid`), sql`, `)})`);
    for (const f of found) if (f.db_schema) schemas.set(f.id, f.db_schema);
  }
  for (const h of hits) {
    if (h.kind === "page") out[h.id] = { type: "page", status: null, href: `/p/${h.id}` };
    else if (h.kind === "database") out[h.id] = { type: schemas.get(h.id)?.board ? "board" : "database", status: null, href: `/p/${h.id}` };
  }
  if (!own || !rows.length) return out;

  const { notesItems, noteDoneProperty } = await import("./notes-model");
  const { eigenarenVanLijsten, gedeeldeNotitieHref } = await import("./gedeeld");
  const owners = await eigenarenVanLijsten(rows.flatMap((r) => (r.parent_id && r.parent_id !== own.notes && r.parent_id !== own.todo && r.parent_id !== own.calendar ? [r.parent_id] : [])));
  const { databaseScopes } = await import("./databases");
  const scopeIds = new Set<string>();
  for (const r of rows) {
    if (!r.parent_id || r.parent_id === own.notes || r.parent_id === own.todo || r.parent_id === own.calendar || owners.has(r.parent_id)) continue;
    const schema = schemas.get(r.parent_id);
    if (!schema) continue;
    const sub = isSubitemRow(schema, r.props ?? {});
    if (firstOfType(schemaForLevel(schema, sub), "status")) scopeIds.add(r.parent_id);
  }
  const scopes = await databaseScopes(user, [...scopeIds]);
  for (const r of rows) {
    const schema = r.parent_id ? schemas.get(r.parent_id) : undefined;
    const props = r.props ?? {};
    const href = `?item=${r.id}`;
    if (!schema) {
      out[r.id] = { type: "item", status: null, href };
      continue;
    }
    const doneBox = noteDoneProperty(schema);
    const done = Boolean(doneBox && props[doneBox.id] === true) ? { label: "Klaar", color: "green" } : null;
    if (r.parent_id === own.notes) {
      const [item] = notesItems(schema, notesViewOf(schema), [{ id: r.id, title: "", props, createdAt: "", updatedAt: "" }]);
      out[r.id] = { type: item?.kind === "task" ? "todo" : "note", status: done, href };
    } else if (r.parent_id === own.todo || r.parent_id === own.calendar) {
      out[r.id] = { type: "todo", status: done, href };
    } else if (owners.has(r.parent_id!)) {
      // Gedeeld met mij (src/lib/gedeeld.ts): een notitie of to-do van een collega opent in Notities & taken, net als
      // via de zijbalk (NAV-8).
      const owner = owners.get(r.parent_id!)!;
      const kind = owner.lijst === "notes" ? notesItems(schema, notesViewOf(schema), [{ id: r.id, title: "", props, createdAt: "", updatedAt: "" }])[0]?.kind : "task";
      out[r.id] = { type: kind === "task" ? "todo" : "note", status: done, href: owner.id === user.id ? href : gedeeldeNotitieHref(r.id) };
    } else {
      const sub = isSubitemRow(schema, props);
      const status = firstOfType(schemaForLevel(schema, sub), "status");
      // Een statuskolom die jij op dit bord niet mag zien, blijft ook hier verborgen.
      const scope = scopes.get(r.parent_id!);
      const option = status && scope && !scope.perms.hiddenColumns.has(status.id) ? status.options?.find((o) => o.id === props[status.id]) : undefined;
      out[r.id] = { type: sub ? "subitem" : "item", status: option ? { label: option.name, color: option.color } : done, href };
    }
  }
  return out;
}
