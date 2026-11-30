import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { createRow, getDatabase, saveSchema } from "./databases";
import { isComputed, newId, type DbSchema } from "./db-model";

/**
 * Sjablonen voor nieuwe rijen (zoals de templates van een Notion-database): een rij met zijn velden en de tekst op
 * zijn pagina bewaren, en er later met één klik een nieuwe rij van maken. Bewaard in het schema van de database, dus
 * met dezelfde rechten als velden en weergaven aanpassen.
 */

const content = () => import("./api/content");

/** Een bestaande rij als sjabloon bewaren. */
export async function saveRowAsTemplate(user: CurrentUser, rowId: string, name: string) {
  const access = await getPageAccess(user, rowId);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Alleen een rij van een database kan een sjabloon worden.");
  const databaseId = access.page.parentId;
  const data = await getDatabase(user, databaseId);
  if (!data.canEditSchema) throw new AccessError("Je mag de sjablonen van deze database niet aanpassen.");
  const row = data.rows.find((r) => r.id === rowId);
  if (!row) throw new AccessError("Deze rij bestaat niet (meer).");
  const schema = data.schema;
  // Alleen gewone velden; berekende velden, het ID en de koppeling naar een hoofditem horen niet in een sjabloon.
  const props = Object.fromEntries(
    Object.entries(row.props).filter(([k, v]) => {
      const p = schema.properties.find((x) => x.id === k);
      return p && !isComputed(p.type) && !p.subitems && v !== null && v !== undefined;
    }),
  );
  const { readContent } = await content();
  const read = (await readContent(user, rowId, "blocks")) as { blocks: unknown[] };
  const blocks = read.blocks.length === 1 && JSON.stringify(read.blocks[0]).includes('"content":[]') ? [] : read.blocks;
  const template = { id: newId("t"), name: name.trim().slice(0, 100) || row.title || "Sjabloon", title: row.title, props, ...(blocks.length ? { blocks } : {}) };
  const templates = [...(schema.templates ?? []), template];
  if (templates.length > 20) throw new AccessError("Een database kan hoogstens 20 sjablonen hebben.");
  await saveSchema(user, databaseId, { ...schema, templates } satisfies DbSchema);
  return { databaseId, template: { id: template.id, name: template.name } };
}

export async function deleteTemplate(user: CurrentUser, databaseId: string, templateId: string) {
  const data = await getDatabase(user, databaseId);
  if (!data.canEditSchema) throw new AccessError("Je mag de sjablonen van deze database niet aanpassen.");
  const templates = (data.schema.templates ?? []).filter((t) => t.id !== templateId);
  await saveSchema(user, databaseId, { ...data.schema, templates: templates.length ? templates : undefined });
}

/** Nieuwe rij uit een sjabloon: velden en tekst overnemen. Extra waarden (zoals de groep van een bord) gaan voor. */
export async function createFromTemplate(user: CurrentUser, databaseId: string, templateId: string, extra: Record<string, unknown> = {}) {
  const [page] = await db.select({ dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, databaseId));
  const data = await getDatabase(user, databaseId);
  const t = (data.schema.templates ?? []).find((x) => x.id === templateId);
  if (!page || !t) throw new AccessError("Dit sjabloon bestaat niet (meer).");
  const today = new Date().toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", year: "numeric" });
  const row = await createRow(user, databaseId, { title: (t.title || t.name).replace(/\{datum\}/g, today), props: { ...t.props, ...extra } });
  if (t.blocks?.length) {
    const { writeContent } = await content();
    await writeContent(user, row.id, { blocks: t.blocks, mode: "replace" });
  }
  return row;
}
