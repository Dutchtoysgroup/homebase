import "server-only";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { cleanProps, createRow, getDatabaseInfo, getDatabaseSelection, saveSchema, SchemaConflictError } from "./databases";
import { isComputed, newId, type DbSchema } from "./db-model";
import { maakBon } from "./herstel";

/**
 * Sjablonen voor nieuwe rijen (zoals de templates van een Notion-database): een rij met zijn velden en de tekst op
 * zijn pagina bewaren, en er later met één klik een nieuwe rij van maken. Bewaard in het schema van de database, dus
 * met dezelfde rechten als velden en weergaven aanpassen.
 */

const content = () => import("./api/content");

type Template = NonNullable<DbSchema["templates"]>[number];

/** Een sjabloon dat al zo heet (hoofdletters tellen niet), behalve `exceptId`. */
function nameTaken(templates: Template[], name: string, exceptId?: string) {
  const n = name.trim().toLowerCase();
  return templates.some((t) => t.id !== exceptId && t.name.trim().toLowerCase() === n);
}

/** Hooguit één standaardsjabloon: wordt `id` het standaardsjabloon, dan is geen ander het meer. */
function withDefault(templates: Template[], id: string, isDefault: boolean | undefined): Template[] {
  if (isDefault === undefined) return templates;
  return templates.map((t) => {
    const next = t.id === id ? isDefault : isDefault ? false : t.default;
    const { default: _old, ...rest } = t;
    return next ? { ...rest, default: true } : rest;
  });
}

/**
 * De sjablonen van een database aanpassen, zonder andermans wijziging weg te gooien. Het schema wordt bewaard met de
 * versie die we lazen als basis; paste iemand het intussen aan (een veld erbij, een weergave), dan lezen we opnieuw en
 * passen we dezelfde wijziging toe op de nieuwste versie (hooguit drie keer).
 */
async function changeTemplates(user: CurrentUser, databaseId: string, change: (schema: DbSchema) => Template[]) {
  for (let attempt = 1; ; attempt++) {
    const data = await getDatabaseInfo(user, databaseId);
    if (!data.canEditSchema) throw new AccessError("Je mag de sjablonen van dit bord niet aanpassen.");
    const templates = change(data.schema);
    try {
      await saveSchema(user, databaseId, { ...data.schema, templates: templates.length ? templates : undefined }, data.schema, { templates: true });
      return templates;
    } catch (e) {
      if (!(e instanceof SchemaConflictError) || attempt >= 3) throw e;
    }
  }
}

/** Het standaardsjabloon van een database, als er een is. */
export function defaultTemplate(schema: DbSchema): Template | undefined {
  return schema.templates?.find((t) => t.default);
}

/**
 * Een bestaande rij als sjabloon bewaren. `title` is de naam die nieuwe rijen krijgen (standaard de naam van de rij;
 * {datum} wordt de datum van vandaag), `isDefault` maakt het het standaardsjabloon.
 */
export async function saveRowAsTemplate(user: CurrentUser, rowId: string, name: string, opts: { title?: string; isDefault?: boolean } = {}) {
  const access = await getPageAccess(user, rowId);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Alleen een item van een bord kan een sjabloon worden.");
  const databaseId = access.page.parentId;
  const data = await getDatabaseSelection(user, databaseId, [access.page]);
  if (!data.canEditSchema) throw new AccessError("Je mag de sjablonen van dit bord niet aanpassen.");
  const row = data.rows.find((r) => r.id === rowId);
  if (!row) throw new AccessError("Dit item bestaat niet (meer).");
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
  const finalName = name.trim().slice(0, 100) || row.title || "Sjabloon";
  const template: Template = { id: newId("t"), name: finalName, title: (opts.title ?? row.title).slice(0, 300), props, ...(blocks.length ? { blocks } : {}) };
  await changeTemplates(user, databaseId, (fresh) => {
    if (nameTaken(fresh.templates ?? [], finalName)) throw new AccessError(`Er is al een sjabloon "${finalName}". Kies een andere naam, of pas dat sjabloon aan.`);
    const templates = withDefault([...(fresh.templates ?? []), template], template.id, opts.isDefault);
    if (templates.length > 20) throw new AccessError("Een bord kan hoogstens 20 sjablonen hebben.");
    return templates;
  });
  return { databaseId, template: { id: template.id, name: template.name, title: template.title, default: Boolean(opts.isDefault) } };
}

/** Naam, titel voor nieuwe rijen, standaardwaarden of standaard-zijn van een sjabloon aanpassen. */
export async function updateTemplate(
  user: CurrentUser,
  databaseId: string,
  templateId: string,
  patch: { name?: string; title?: string; props?: Record<string, unknown>; isDefault?: boolean },
) {
  const name = patch.name?.trim().slice(0, 100);
  if (patch.name !== undefined && !name) throw new AccessError("Een sjabloon heeft een naam nodig.");
  const templates = await changeTemplates(user, databaseId, (fresh) => {
    const all = fresh.templates ?? [];
    const t = all.find((x) => x.id === templateId);
    if (!t) throw new AccessError("Dit sjabloon bestaat niet (meer).");
    if (name && nameTaken(all, name, templateId)) throw new AccessError(`Er is al een sjabloon "${name}".`);
    const next: Template = {
      ...t,
      ...(name ? { name } : {}),
      ...(patch.title !== undefined ? { title: patch.title.slice(0, 300) } : {}),
      ...(patch.props ? { props: cleanProps(fresh, patch.props) } : {}),
    };
    return withDefault(all.map((x) => (x.id === templateId ? next : x)), templateId, patch.isDefault);
  });
  const saved = templates.find((x) => x.id === templateId)!;
  return { id: saved.id, name: saved.name, title: saved.title, default: Boolean(saved.default) };
}

export async function deleteTemplate(user: CurrentUser, databaseId: string, templateId: string) {
  let weg: { template: Template; index: number } | null = null;
  await changeTemplates(user, databaseId, (fresh) => {
    const index = (fresh.templates ?? []).findIndex((t) => t.id === templateId);
    weg = index < 0 ? null : { template: fresh.templates![index]!, index };
    return (fresh.templates ?? []).filter((t) => t.id !== templateId);
  });
  return { bon: weg ? maakBon(user, "sjabloon", { databaseId, ...(weg as { template: Template; index: number }) }) : null };
}

/** Een net verwijderd sjabloon terug op zijn plek (Ongedaan maken). Kwam er een ander standaardsjabloon, dan blijft dat het. */
export async function restoreTemplate(user: CurrentUser, wat: unknown) {
  const { databaseId, template, index } = wat as { databaseId: string; template: Template; index: number };
  await changeTemplates(user, databaseId, (fresh) => {
    const all = fresh.templates ?? [];
    if (all.some((x) => x.id === template.id)) return all;
    if (nameTaken(all, template.name)) throw new AccessError(`Er is al een sjabloon "${template.name}".`);
    if (all.length >= 20) throw new AccessError("Een bord kan hoogstens 20 sjablonen hebben.");
    const { default: standaard, ...rest } = template;
    const terug: Template = standaard && !all.some((x) => x.default) ? { ...rest, default: true } : rest;
    return [...all.slice(0, index), terug, ...all.slice(index)];
  });
}

/**
 * Nieuwe rij uit een sjabloon: velden en tekst overnemen. Extra waarden (zoals de groep van een bord) gaan voor, en
 * een meegegeven `title` vervangt de titel van het sjabloon. Zonder `templateId`: het standaardsjabloon.
 */
export async function createFromTemplate(user: CurrentUser, databaseId: string, templateId: string | undefined, extra: Record<string, unknown> = {}, title?: string) {
  const data = await getDatabaseInfo(user, databaseId);
  const t = templateId ? (data.schema.templates ?? []).find((x) => x.id === templateId) : defaultTemplate(data.schema);
  if (!t) throw new AccessError(templateId ? "Dit sjabloon bestaat niet (meer)." : "Dit bord heeft geen standaardsjabloon.");
  const today = new Date().toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", year: "numeric" });
  const row = await createRow(user, databaseId, { title: title?.trim() ? title : (t.title || t.name).replace(/\{datum\}/g, today), props: { ...t.props, ...extra } });
  if (t.blocks?.length) {
    const { writeContent } = await content();
    await writeContent(user, row.id, { blocks: freshBlockIds(t.blocks), mode: "replace" });
  }
  return row;
}

/** Elke rij uit een sjabloon krijgt eigen blok-id's, anders delen rijen ze (en verwijzingen naar een blok worden dubbelzinnig). */
function freshBlockIds(blocks: unknown[]): unknown[] {
  return blocks.map((b) => {
    if (!b || typeof b !== "object") return b;
    const block = b as { id?: unknown; children?: unknown };
    return { ...block, ...(typeof block.id === "string" ? { id: crypto.randomUUID() } : {}), ...(Array.isArray(block.children) ? { children: freshBlockIds(block.children) } : {}) };
  });
}
