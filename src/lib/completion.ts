import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { getPageAccess, type CurrentUser } from "./access";
import { isRowOpen } from "./db-compute";
import { t } from "./teksten";
import { dbSchemaSchema } from "./db-validation";
import { firstOfType, schemaForLevel, subitemProperty, type Props } from "./db-model";

/**
 * R38: voordat je een item afvinkt, zegt Homebase wat dat verder doet.
 * - Meerdere eigenaren: afvinken zet het item op Klaar voor iedereen ("ook voor Sven").
 * - Open subitems: het item gaat op Klaar, de subitems niet ("3 subitems staan nog open").
 * To-do's en notities hebben dit niet: die zijn van jou alleen.
 */
export type DoneChoice = { id: string; name: string; color?: string };
/** doneOptions: heeft de status meer dan één "klaar"-optie (zoals Live en Volledig afgerond), dan kies je er een. */
export type CompletionWarnings = { others: string[]; openSubitems: number; doneOptions: DoneChoice[] };

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

export async function completionWarnings(user: CurrentUser, rowId: string): Promise<CompletionWarnings> {
  const access = await getPageAccess(user, rowId);
  const none = { others: [], openSubitems: 0, doneOptions: [] };
  if (access.page.kind !== "row" || !access.page.parentId) return none;
  const dbId = access.page.parentId;
  const [row] = await db.select({ props: pages.props }).from(pages).where(eq(pages.id, rowId));
  const [parent] = await db.select({ schema: pages.dbSchema }).from(pages).where(eq(pages.id, dbId));
  const parsed = dbSchemaSchema.safeParse(parent?.schema);
  if (!parsed.success) return none;
  const schema = parsed.data;
  const props = (row?.props as Props | null) ?? {};
  const sub = subitemProperty(schema, dbId);
  const isSub = Boolean(sub && Array.isArray(props[sub.id]) && (props[sub.id] as unknown[]).length);
  const scoped = schemaForLevel(schema, isSub);

  const ids = new Set<string>();
  for (const p of scoped.properties) {
    if (p.type !== "person" || !Array.isArray(props[p.id])) continue;
    for (const id of props[p.id] as string[]) if (id !== user.id) ids.add(id);
  }
  const others = ids.size
    ? (await db.select({ name: users.name }).from(users).where(and(inArray(users.id, [...ids]), eq(users.active, true)))).map((u) => firstName(u.name)).sort()
    : [];

  let openSubitems = 0;
  if (sub && !isSub) {
    const children = await db
      .select({ props: pages.props })
      .from(pages)
      .where(and(eq(pages.parentId, dbId), eq(pages.kind, "row"), isNull(pages.deletedAt), sql`${pages.props} -> ${sub.id} @> ${JSON.stringify([rowId])}::jsonb`));
    const subSchema = schemaForLevel(schema, true);
    openSubitems = children.filter((c) => isRowOpen(subSchema, (c.props as Props | null) ?? {})).length;
  }
  const status = firstOfType(scoped, "status");
  const done = (status?.options ?? []).filter((o) => o.group === "done");
  const doneOptions = done.length > 1 ? done.map((o) => ({ id: o.id, name: o.name, ...(o.color ? { color: o.color } : {}) })) : [];
  return { others, openSubitems, doneOptions };
}

/** De waarschuwing als één zin, of null. Voor het scherm en voor de API. */
export function completionMessage(w: CompletionWarnings): string | null {
  const parts: string[] = [];
  if (w.others.length) {
    const namen = w.others.length === 1 ? w.others[0] : `${w.others.slice(0, -1).join(", ")} en ${w.others.at(-1)}`;
    parts.push(t("afvinken.ookVoor", { namen }));
  }
  if (w.openSubitems === 1) parts.push(t("afvinken.openSubitem"));
  else if (w.openSubitems) parts.push(t("afvinken.openSubitems", { n: w.openSubitems }));
  return parts.length ? parts.join(" ") : null;
}
