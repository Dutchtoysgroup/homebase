import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { AccessError, getPageAccess, requirePageLevel, type CurrentUser } from "./access";
import { can } from "./permissions";
import { groupOf } from "./board-model";
import { updateRow } from "./databases";
import { dbSchemaSchema } from "./db-validation";
import { newId, subitemProperty, type DbSchema, type Option, type Props } from "./db-model";
import { ARCHIVE_GROUP_NAME, isArchiveBin } from "./archive-model";

/**
 * Archiveren (R21, 1.60 zoals in Monday). Een gearchiveerd item verdwijnt van het bord en staat in het archief: per bord
 * (knop Archief in de bordkop) en overkoepelend (Archief in de zijbalk). Onder water staat het in een archiefgroep van
 * het bord (R5), die het bord niet meer toont en die overal al buiten beschouwing bleef (Mijn werk, kalenders, tellers,
 * automatiseringen). Losse items gaan naar de groep "Archief" (de bak); een hele groep archiveren maakt van die groep
 * een archiefgroep, met zijn items.
 *
 * Bij het item onthouden we wanneer, door wie en uit welke groep (archivedAt, archivedBy, archivedFrom), zodat het
 * archief dat kan tonen en Terugzetten het item weer op zijn oude plek zet.
 */

export { ARCHIVE_GROUP_NAME } from "./archive-model";

async function boardOf(databaseId: string): Promise<{ schema: DbSchema; groupProperty: string }> {
  const [row] = await db.select({ kind: pages.kind, dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, databaseId));
  const parsed = row?.kind === "database" ? dbSchemaSchema.safeParse(row.dbSchema) : null;
  if (!parsed?.success || !parsed.data.board) throw new AccessError("Archiveren kan alleen op een bord.");
  return { schema: parsed.data, groupProperty: parsed.data.board.groupProperty };
}

/**
 * De bak voor losse items: de archiefgroep met de naam Archief (zoals ensureArchiveGroup hem maakt). Een gearchiveerde
 * groep met een andere naam is geen bak: een item uit Q4 hoort niet in de gearchiveerde groep Q3.
 */
const archiveGroupIn = (schema: DbSchema, groupProperty: string): Option | undefined => {
  const groups = schema.properties.find((p) => p.id === groupProperty)?.options ?? [];
  return groups.find(isArchiveBin);
};

/** Bij het item onthouden: wanneer, door wie en uit welke groep (of wissen bij terugzetten). */
export async function markArchived(rowId: string, by: string | null, from: string | null) {
  await db.update(pages).set({ archivedAt: new Date(), archivedBy: by, archivedFrom: from }).where(eq(pages.id, rowId));
}

async function clearArchived(rowId: string) {
  await db.update(pages).set({ archivedAt: null, archivedBy: null, archivedFrom: null }).where(eq(pages.id, rowId));
}

/**
 * De archiefgroep van een bord; maakt hem als hij er nog niet is. Zonder rechtencontrole: de aanroeper controleert
 * (archiveRow) of het is een automatisering die al namens het bord werkt.
 */
export async function ensureArchiveGroup(databaseId: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, databaseId)).for("update");
    const schema = dbSchemaSchema.parse(row?.dbSchema);
    if (!schema.board) throw new AccessError("Archiveren kan alleen op een bord.");
    const gp = schema.board.groupProperty;
    const existing = archiveGroupIn(schema, gp);
    if (existing) return existing.id;
    const option: Option = { id: newId("o"), name: ARCHIVE_GROUP_NAME, color: "gray", archive: true };
    const next = dbSchemaSchema.parse({
      ...schema,
      properties: schema.properties.map((p) => (p.id === gp ? { ...p, options: [...(p.options ?? []), option] } : p)),
    });
    await tx.update(pages).set({ dbSchema: next, updatedAt: new Date() }).where(eq(pages.id, databaseId));
    return option.id;
  });
}

export type ArchiveResult = { rowId: string; groupId: string; previousGroupId: string | null };

/** Een item archiveren. Stond het al in een archiefgroep, dan verandert er niets. */
export async function archiveRow(user: CurrentUser, rowId: string): Promise<ArchiveResult> {
  const access = await getPageAccess(user, rowId);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Dit is geen item.");
  const databaseId = access.page.parentId;
  const { schema, groupProperty } = await boardOf(databaseId);
  const [row] = await db.select({ props: pages.props }).from(pages).where(eq(pages.id, rowId));
  const props = (row?.props as Props | null) ?? {};
  const current = groupOf(schema, props) || null;
  const archive = archiveGroupIn(schema, groupProperty);
  if (archive && current === archive.id) return { rowId, groupId: archive.id, previousGroupId: null };
  // Eerst het item (dat controleert de rechten op het item en de groep), dan zo nodig de archiefgroep.
  const groupId = archive?.id ?? (await (async () => {
    // Zonder archiefgroep: alleen wie het bord mag bewerken, mag er een maken.
    await requirePageLevel(user, databaseId, can.edit);
    return ensureArchiveGroup(databaseId);
  })());
  await updateRow(user, rowId, { props: { [groupProperty]: groupId } });
  await markArchived(rowId, user.id, current);
  return { rowId, groupId, previousGroupId: current };
}

/** Terug uit het archief: naar `toGroupId`, of de eerste groep die geen archiefgroep is. */
export async function unarchiveRow(user: CurrentUser, rowId: string, toGroupId?: string | null): Promise<ArchiveResult> {
  const access = await getPageAccess(user, rowId);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Dit is geen item.");
  const { schema, groupProperty } = await boardOf(access.page.parentId);
  const groups = schema.properties.find((p) => p.id === groupProperty)?.options ?? [];
  const [row] = await db.select({ props: pages.props, from: pages.archivedFrom }).from(pages).where(eq(pages.id, rowId));
  // Gekozen groep, anders de groep waar het vandaan kwam, anders de eerste gewone groep. Nooit terug in een archiefgroep.
  const usable = (id: string | null | undefined) => (id ? groups.find((g) => g.id === id && !g.archive) : undefined);
  const target = usable(toGroupId) || usable(row?.from) || groups.find((g) => !g.archive);
  if (!target) throw new AccessError("Dit bord heeft geen groep om het item in terug te zetten.");
  const current = groupOf(schema, (row?.props as Props | null) ?? {}) || null;
  await updateRow(user, rowId, { props: { [groupProperty]: target.id } });
  await clearArchived(rowId);
  return { rowId, groupId: target.id, previousGroupId: current };
}

/** Een groep archiveren (archiefgroep maken) of weer gewoon maken. Via het schema, met dezelfde rechten. */
export async function setGroupArchived(user: CurrentUser, databaseId: string, groupId: string, archived: boolean) {
  const { schema, groupProperty } = await boardOf(databaseId);
  const groups = schema.properties.find((p) => p.id === groupProperty)?.options ?? [];
  if (!groups.some((g) => g.id === groupId)) throw new AccessError("Deze groep bestaat niet (meer).");
  const next: DbSchema = {
    ...schema,
    properties: schema.properties.map((p) =>
      p.id === groupProperty ? { ...p, options: (p.options ?? []).map((o) => (o.id === groupId ? { ...o, archive: archived || undefined } : o)) } : p,
    ),
  };
  const { saveSchema } = await import("./databases");
  await saveSchema(user, databaseId, next, schema);
  return { groupId, archived };
}

/** Waarom een item in het archief staat (1.64), voor de melding bovenaan de itempagina. Niet gearchiveerd: null. */
export interface RowArchiveInfo {
  /** item: zelf gearchiveerd (de bak); group: met een gearchiveerde groep; parent: het hoofditem staat in het archief; board: het bord. */
  reason: "item" | "group" | "parent" | "board";
  archivedAt: string | null;
  archivedBy: string | null;
  group: string | null;
  parentId: string | null;
}

export async function rowArchiveInfo(rowId: string): Promise<RowArchiveInfo | null> {
  const { archivedRowIds } = await import("./archive-sql");
  if (!(await archivedRowIds([rowId])).has(rowId)) return null;
  const [row] = await db.select({ props: pages.props, parentId: pages.parentId, archivedAt: pages.archivedAt, archivedBy: pages.archivedBy }).from(pages).where(eq(pages.id, rowId));
  if (!row?.parentId) return null;
  const [board] = await db.select({ dbSchema: pages.dbSchema, archivedAt: pages.archivedAt, archivedBy: pages.archivedBy }).from(pages).where(eq(pages.id, row.parentId));
  const name = async (id: string | null | undefined) =>
    id ? ((await db.select({ name: users.name }).from(users).where(eq(users.id, id)))[0]?.name ?? null) : null;
  const parsed = dbSchemaSchema.safeParse(board?.dbSchema);
  const schema = parsed.success ? parsed.data : null;
  const gp = schema?.board?.groupProperty;
  const options = schema?.properties.find((p) => p.id === gp)?.options ?? [];
  const props = (row.props as Props | null) ?? {};
  const sub = schema ? subitemProperty(schema, row.parentId) : null;
  const parentId = sub && Array.isArray(props[sub.id]) ? ((props[sub.id] as string[])[0] ?? null) : null;
  if (parentId && (await archivedRowIds([parentId])).has(parentId) && !board?.archivedAt) {
    return { reason: "parent", archivedAt: null, archivedBy: null, group: null, parentId };
  }
  const group = gp ? options.find((o) => o.id === props[gp] && o.archive) : undefined;
  if (group && isArchiveBin(group)) {
    return { reason: "item", archivedAt: row.archivedAt?.toISOString() ?? null, archivedBy: await name(row.archivedBy), group: null, parentId: null };
  }
  if (group) return { reason: "group", archivedAt: group.archivedAt ?? null, archivedBy: await name(group.archivedBy), group: group.name, parentId: null };
  return { reason: "board", archivedAt: board?.archivedAt?.toISOString() ?? null, archivedBy: await name(board?.archivedBy), group: null, parentId: null };
}
