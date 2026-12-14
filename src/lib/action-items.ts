import "server-only";
import * as Y from "yjs";
import { and, eq, ilike, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { AccessError, getPageAccess, getPageAccessCached, type CurrentUser } from "./access";
import { localParts } from "./automation-model";
import { isRowOpen } from "./db-compute";
import { dbSchemaSchema } from "./db-validation";
import { firstOfType, schemaForLevel, subitemProperty, type DateValue, type DbSchema, type Props } from "./db-model";
import { can } from "./permissions";
import { parseQuickAdd, statusDueProperty } from "./notes-model";
import { FRAGMENT, toBase64 } from "./yjs-text";

/**
 * Actiepunten uit notities (4.4). Een regel met een vinkje in een notitie of notulen wordt een taak:
 * - zonder verdere aanwijzing een to-do voor jezelf;
 * - met een bord erin (`#bord` of `@bord`) een item op dat bord, met de genoemde collega's (`@persoon`) als eigenaar.
 * "morgen", "vrijdag", "12-12" en "!hoog" werken zoals bij snel invoeren.
 *
 * In de tekst blijft een live chip staan (een verwijzing van de soort "task"): vinkje, titel, status en deadline,
 * altijd zoals het nu is. Omdat de chip het id van de taak bewaart, staat de notitie bij het item onder Verwijzingen.
 */

export type ActionLine = {
  /** De tekst van de regel, zonder verwijzingen. */
  text: string;
  /** Genoemde collega's (gebruikers-id's). */
  people?: string[];
  /** Genoemde pagina's; de eerste die een bord (of database) is waar je in mag schrijven, wordt het doel. */
  pages?: string[];
};

export type ActionResult = { id: string; title: string; kind: "todo" | "item"; databaseId: string; databaseTitle: string };

/** Een database waar je rijen in mag zetten, of null. */
async function writableDatabase(user: CurrentUser, pageId: string) {
  try {
    const access = await getPageAccess(user, pageId);
    if (access.page.kind !== "database" || access.page.deletedAt || !can.edit(access.level)) return null;
    const [row] = await db.select({ schema: pages.dbSchema, title: pages.title }).from(pages).where(eq(pages.id, pageId));
    const parsed = dbSchemaSchema.safeParse(row?.schema);
    return parsed.success ? { id: pageId, title: row!.title, schema: parsed.data } : null;
  } catch {
    return null;
  }
}

/** Eén actiepunt maken. `sourcePageId` is de notitie waar de regel in staat (je moet die kunnen zien). */
export async function createActionItem(user: CurrentUser, sourcePageId: string | null, line: ActionLine): Promise<ActionResult> {
  if (sourcePageId) await getPageAccess(user, sourcePageId);
  const parsed = parseQuickAdd(line.text.replace(/\s+/g, " ").trim(), localParts(new Date()).day);
  const title = parsed.title.trim();
  if (!title) throw new AccessError("Typ eerst wat er moet gebeuren.");
  const people = [...new Set(line.people ?? [])];

  let board: Awaited<ReturnType<typeof writableDatabase>> = null;
  for (const id of line.pages ?? []) {
    board = await writableDatabase(user, id);
    if (board) break;
  }

  if (!board) {
    if (people.some((p) => p !== user.id)) {
      throw new AccessError("Kies er ook een bord bij (typ # en de naam van het bord): een to-do is alleen voor jezelf.");
    }
    const notes = await import("./notes");
    const row = await notes.quickAddTask(user, title, parsed.day);
    if (parsed.priority) {
      const { PRIORITY_NAMES } = await import("./notes-model");
      const priority = PRIORITY_NAMES[parsed.priority].toLowerCase() as "hoog" | "middel" | "laag";
      await notes.updateNote(user, { id: row.id, priority }).catch(() => {});
    }
    const [db0] = await db.select({ id: pages.parentId }).from(pages).where(eq(pages.id, row.id));
    const [parent] = db0?.id ? await db.select({ title: pages.title }).from(pages).where(eq(pages.id, db0.id)) : [];
    return { id: row.id, title, kind: "todo", databaseId: db0?.id ?? "", databaseTitle: parent?.title ?? "To Do" };
  }

  const schema = schemaForLevel(board.schema, false);
  const props: Props = {};
  const person = firstOfType(schema, "person");
  if (people.length) {
    if (!person) throw new AccessError(`Het bord "${board.title}" heeft geen kolom voor personen.`);
    const active = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, people), eq(users.active, true)));
    props[person.id] = active.map((u) => u.id);
  }
  const due = statusDueProperty(schema);
  if (parsed.day && due) props[due.id] = { start: parsed.day } satisfies DateValue;
  const { createRow } = await import("./databases");
  const row = await createRow(user, board.id, { title, props });
  return { id: row.id, title, kind: "item", databaseId: board.id, databaseTitle: board.title };
}

// ---------------------------------------------------------------------------------------------
// Live chips
// ---------------------------------------------------------------------------------------------

export type TaskChipInfo =
  | { id: string; missing: true }
  | {
      id: string;
      missing?: false;
      title: string;
      done: boolean;
      status: { name: string; color: string; group: string } | null;
      due: string | null;
      database: { id: string; title: string };
      editable: boolean;
    };

/** Hoe de taken achter de chips er nu voor staan. Wat je niet (meer) kunt zien of weg is, heet "missing". */
export async function taskChips(user: CurrentUser, ids: string[]): Promise<TaskChipInfo[]> {
  const unique = [...new Set(ids)].slice(0, 200);
  if (!unique.length) return [];
  const rows = await db
    .select({ id: pages.id, title: pages.title, props: pages.props, parentId: pages.parentId })
    .from(pages)
    .where(and(inArray(pages.id, unique), eq(pages.kind, "row"), isNull(pages.deletedAt)));
  const parentIds = [...new Set(rows.map((r) => r.parentId).filter((x): x is string => Boolean(x)))];
  const parents = new Map<string, { title: string; schema: DbSchema }>();
  if (parentIds.length) {
    for (const p of await db.select({ id: pages.id, title: pages.title, schema: pages.dbSchema }).from(pages).where(inArray(pages.id, parentIds))) {
      const parsed = dbSchemaSchema.safeParse(p.schema);
      if (parsed.success) parents.set(p.id, { title: p.title, schema: parsed.data });
    }
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  // Gearchiveerd (1.64) telt als afgerond: geen open taak meer.
  const archived = await (await import("./archive-sql")).archivedRowIds(rows.map((r) => r.id));
  const out: TaskChipInfo[] = [];
  for (const id of unique) {
    const r = byId.get(id);
    const parent = r?.parentId ? parents.get(r.parentId) : undefined;
    const access = r && parent ? await getPageAccessCached(user, id).catch(() => null) : null;
    if (!r || !parent || !access) {
      out.push({ id, missing: true });
      continue;
    }
    const props = (r.props as Props | null) ?? {};
    const sub = subitemProperty(parent.schema, r.parentId!);
    const isSub = Boolean(sub && Array.isArray(props[sub.id]) && (props[sub.id] as unknown[]).length);
    const schema = schemaForLevel(parent.schema, isSub);
    const statusProp = firstOfType(schema, "status");
    const option = statusProp?.options?.find((o) => o.id === props[statusProp.id]);
    const dueProp = statusDueProperty(schema);
    const due = dueProp ? (((props[dueProp.id] as DateValue | null) ?? null)?.start ?? null) : null;
    out.push({
      id,
      title: r.title || "Naamloos",
      done: archived.has(id) || !isRowOpen(schema, props),
      status: option ? { name: option.name, color: option.color ?? "gray", group: option.group ?? "todo" } : null,
      due,
      database: { id: r.parentId!, title: parent.title },
      editable: can.edit(access.level) && !access.page.deletedAt,
    });
  }
  return out;
}

/** Borden en databases waar je een item op kunt zetten, voor het menu achter #. */
export async function boardTargets(user: CurrentUser, query: string): Promise<{ id: string; title: string; isBoard: boolean }[]> {
  const like = `%${query.trim().replace(/[\\%_]/g, (m) => "\\" + m)}%`;
  const candidates = await db
    .select({ id: pages.id, title: pages.title, isBoard: sql<boolean>`(${pages.dbSchema} -> 'board') IS NOT NULL` })
    .from(pages)
    .where(and(eq(pages.kind, "database"), isNull(pages.deletedAt), isNull(pages.archivedAt), ilike(pages.title, like)))
    .orderBy(sql`(${pages.dbSchema} -> 'board') IS NULL`, sql`${pages.updatedAt} DESC`)
    .limit(60);
  const out: { id: string; title: string; isBoard: boolean }[] = [];
  for (const c of candidates) {
    if (out.length >= 8) break;
    const ok = await getPageAccessCached(user, c.id).then((a) => can.edit(a.level), () => false);
    if (ok) out.push({ id: c.id, title: c.title || "Naamloos", isBoard: Boolean(c.isBoard) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Alles in één keer (ook voor de API en de MCP): open vinkjes in de tekst van een pagina omzetten
// ---------------------------------------------------------------------------------------------

/**
 * Wat er in een regel staat: tekst, genoemde personen en pagina's. In het Yjs-document staan verwijzingen als losse
 * elementen naast de tekststukken (zo slaat y-prosemirror inline-elementen op).
 */
function readLine(content: Y.XmlElement): ActionLine & { chips: number } {
  const line = { text: "", people: [] as string[], pages: [] as string[], chips: 0 };
  const mention = (el: Y.XmlElement) => {
    const kind = el.getAttribute("kind");
    const target = el.getAttribute("targetId");
    if (typeof target !== "string" || !target) return;
    if (kind === "person") line.people.push(target);
    else if (kind === "page") line.pages.push(target);
    else if (kind === "task") line.chips++;
  };
  for (const node of content.toArray()) {
    if (node instanceof Y.XmlText) {
      for (const op of node.toDelta() as { insert: unknown }[]) {
        if (typeof op.insert === "string") line.text += op.insert;
        else if (op.insert instanceof Y.XmlElement && op.insert.nodeName === "mention") mention(op.insert);
      }
    } else if (node instanceof Y.XmlElement && node.nodeName === "mention") mention(node);
  }
  return line;
}

export type ConvertResult = { created: ActionResult[]; skipped: { text: string; reason: string }[] };

/**
 * Zet alle open vinkjes in de tekst van een pagina om naar taken of items. Elke omgezette regel wordt een gewone
 * regel met een chip; wat niet lukt (bijvoorbeeld een collega zonder bord), blijft staan en komt in `skipped`.
 */
export async function convertActionItems(user: CurrentUser, pageId: string): Promise<ConvertResult> {
  const access = await getPageAccess(user, pageId);
  if (!can.edit(access.level) || access.page.deletedAt) throw new AccessError("Je kunt deze pagina niet bewerken.");
  if (access.page.kind === "database") throw new AccessError("Een bord heeft geen tekst.");
  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  const doc = new Y.Doc();
  const result: ConvertResult = { created: [], skipped: [] };
  try {
    if (row?.doc) Y.applyUpdate(doc, new Uint8Array(row.doc));
    const before = Y.encodeStateVector(doc);
    const open: Y.XmlElement[] = [];
    const walk = (node: Y.XmlElement | Y.XmlFragment) => {
      for (const child of node.toArray()) {
        if (!(child instanceof Y.XmlElement)) continue;
        if (child.nodeName === "blockContainer") {
          const content = child.get(0);
          if (content instanceof Y.XmlElement && content.nodeName === "checkListItem" && String(content.getAttribute("checked")) !== "true") open.push(child);
        }
        walk(child);
      }
    };
    walk(doc.getXmlFragment(FRAGMENT));
    if (!open.length) return result;

    const { editor } = await import("./api/content");
    const ed = await editor();
    for (const container of open) {
      const content = container.get(0) as Y.XmlElement;
      const line = readLine(content);
      if (line.chips || !line.text.trim()) continue;
      try {
        const made = await createActionItem(user, pageId, line);
        result.created.push(made);
        // De regel vervangen door een gewone regel met de chip (zelfde blok, zelfde plek, kinderen blijven).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const temp = ed.blocksToYDoc([{ type: "paragraph", content: [{ type: "mention", props: { kind: "task", targetId: made.id, label: made.title } }, " "] }] as any, FRAGMENT);
        const tempContainer = (temp.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement).get(0) as Y.XmlElement;
        const paragraph = (tempContainer.get(0) as Y.XmlElement).clone();
        doc.transact(() => {
          container.delete(0, 1);
          container.insert(0, [paragraph]);
        });
        temp.destroy();
      } catch (e) {
        if (!(e instanceof AccessError)) throw e;
        result.skipped.push({ text: line.text.trim(), reason: e.message });
      }
    }
    if (result.created.length) {
      const { applyDocUpdate } = await import("./docs");
      await applyDocUpdate(user, pageId, toBase64(Y.encodeStateAsUpdate(doc, before)));
    }
    return result;
  } finally {
    doc.destroy();
  }
}
