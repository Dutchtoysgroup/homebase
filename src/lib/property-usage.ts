import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { boardAutomations, boardRules, pages } from "@/db/schema";
import { getPageAccess, getPageAccessCached, type CurrentUser } from "./access";
import { dbSchemaSchema } from "./db-validation";
import { firstOfType, schemaForLevel, type DbSchema } from "./db-model";
import { statusDueProperty } from "./notes-model";

/**
 * R41: een kolom verwijderen mag niet stil iets anders breken.
 *
 * `propertyUsage` zegt vóór het verwijderen wat er van een veld afhangt, in gewone taal. `afterPropertiesRemoved`
 * ruimt na het verwijderen op wat buiten het schema staat: regels per kolom gaan weg en automatiseringen die het veld
 * gebruikten, gaan uit (een automatisering die half werkt, is erger dan een die niets doet). Wat in het schema zelf
 * naar het veld wees (filters, sorteringen, formuliervragen, de deadlinekolom), haalt `withoutProperties` weg.
 */

export type PropertyUse = {
  kind: "board" | "task" | "view" | "form" | "formula" | "rollup" | "automation" | "rule" | "page";
  /** Eén regel tekst, bijvoorbeeld 'Automatisering "Klaar → archief" (gaat uit)'. */
  text: string;
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const containsId = (column: unknown, id: string) => sql`position(${id} in ${column}::text) > 0`;
/** Automatiseringen van dit bord, of van een ander bord die naar dit bord verwijzen, en die het veld noemen. */
const autoUses = (databaseId: string, propertyId: string) => {
  const text = sql`(${boardAutomations.trigger}::text || ${boardAutomations.conditions}::text || ${boardAutomations.actions}::text)`;
  return sql`(${boardAutomations.pageId} = ${databaseId} OR position(${databaseId} in ${text}) > 0) AND position(${propertyId} in ${text}) > 0`;
};

export async function propertyUsage(user: CurrentUser, databaseId: string, propertyId: string): Promise<PropertyUse[]> {
  await getPageAccess(user, databaseId);
  const [row] = await db.select({ schema: pages.dbSchema }).from(pages).where(eq(pages.id, databaseId));
  const schema = dbSchemaSchema.parse(row?.schema);
  const prop = schema.properties.find((p) => p.id === propertyId);
  if (!prop) return [];
  const uses: PropertyUse[] = [];

  // Het bord en de taken.
  if (schema.board?.groupProperty === propertyId) uses.push({ kind: "board", text: "De groepen van het bord (deze kolom kan niet weg)" });
  for (const subitem of [false, true]) {
    const scoped = schemaForLevel(schema, subitem);
    if (!scoped.properties.some((p) => p.id === propertyId)) continue;
    const label = subitem && schema.properties.some((p) => p.level) ? " van subitems" : "";
    if (statusDueProperty(scoped)?.id === propertyId) uses.push({ kind: "task", text: `Telt als deadline${label}: Mijn werk, herinneringen en deadlinemails` });
    if (firstOfType(scoped, "status")?.id === propertyId) uses.push({ kind: "task", text: `De status${label} waarmee taken afgevinkt worden` });
  }

  // Weergaven en formulieren in deze database.
  for (const v of schema.views) {
    if (v.form?.questions.some((q) => q.property === propertyId)) uses.push({ kind: "form", text: `Vraag in formulier "${v.name}"` });
    const how = [
      v.filters.some((f) => f.property === propertyId) && "filter",
      v.sorts.some((s) => s.property === propertyId || s.subitemProperty === propertyId) && "sortering",
      v.colorRules?.some((r) => r.property === propertyId) && "kleur",
      v.groupBy === propertyId && "groepering",
      v.dateProperty === propertyId && "datum",
    ].filter(Boolean);
    if (how.length) uses.push({ kind: "view", text: `${how.join(", ").replace(/^./, (c) => c.toUpperCase())} in weergave "${v.name}"` });
  }

  // Formules en samentellingen, hier en in databases die hierheen koppelen.
  for (const p of schema.properties) {
    if (p.id === propertyId) continue;
    if (p.formula && new RegExp(`prop\\(\\s*(["'])${prop.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\1\\s*\\)`).test(p.formula.expression)) {
      uses.push({ kind: "formula", text: `Formule "${p.name}"` });
    }
    if (p.rollup && (p.rollup.relation === propertyId || p.rollup.target === propertyId)) uses.push({ kind: "rollup", text: `Samentelling "${p.name}"` });
  }
  const others = await db
    .select({ id: pages.id, title: pages.title, schema: pages.dbSchema })
    .from(pages)
    .where(and(eq(pages.kind, "database"), sql`${pages.id} <> ${databaseId}`, sql`${pages.deletedAt} IS NULL`, containsId(pages.dbSchema, propertyId)));
  for (const o of others) {
    const parsed = dbSchemaSchema.safeParse(o.schema);
    if (!parsed.success) continue;
    const s: DbSchema = parsed.data;
    for (const v of s.views) {
      const used = v.calendarSources?.some((c) => c.databaseId === databaseId &&
        (c.dateProperty === propertyId || c.subitemDateProperty === propertyId || c.filters?.some((f) => f.property === propertyId)));
      if (!used) continue;
      const visible = await getPageAccessCached(user, o.id).then(() => true, () => false);
      uses.push({ kind: "view", text: visible ? `Kalender "${v.name}" in "${o.title || "Naamloos"}"` : "Een kalender in een bord dat je niet kunt openen" });
    }
    for (const p of s.properties) {
      if (!p.rollup || p.rollup.target !== propertyId) continue;
      const rel = s.properties.find((r) => r.id === p.rollup!.relation);
      if (rel?.relation?.databaseId !== databaseId) continue;
      const visible = await getPageAccessCached(user, o.id).then(() => true, () => false);
      uses.push({ kind: "rollup", text: visible ? `Samentelling "${p.name}" in "${o.title || "Naamloos"}"` : "Een samentelling in een bord dat je niet kunt openen" });
    }
  }

  // Automatiseringen en regels per kolom.
  const autos = await db
    .select({ name: boardAutomations.name, enabled: boardAutomations.enabled })
    .from(boardAutomations)
    .where(autoUses(databaseId, propertyId));
  for (const a of autos) uses.push({ kind: "automation", text: `Automatisering "${a.name || "Naamloos"}"${a.enabled ? " (gaat uit)" : ""}` });
  const rules = await db
    .select({ pageId: boardRules.pageId })
    .from(boardRules)
    .where(and(eq(boardRules.pageId, databaseId), eq(boardRules.targetType, "column"), eq(boardRules.targetId, propertyId)));
  if (rules.length) uses.push({ kind: "rule", text: "Rechten op deze kolom (wie hem ziet of aanpast)" });

  // Blokken op pagina's (grafieken en databaseblokken), op id in de tekst.
  const onPages = await db
    .select({ id: pages.id, title: pages.title })
    .from(pages)
    .where(and(sql`${pages.deletedAt} IS NULL`, sql`${pages.doc} IS NOT NULL`, sql`position(convert_to(${propertyId}, 'UTF8') in ${pages.doc}) > 0`))
    .limit(50);
  let hidden = 0;
  for (const p of onPages) {
    const visible = await getPageAccessCached(user, p.id).then(() => true, () => false);
    if (visible) uses.push({ kind: "page", text: `Grafiek of blok op pagina "${p.title || "Naamloos"}"` });
    else hidden++;
  }
  if (hidden) uses.push({ kind: "page", text: `${hidden} ${hidden === 1 ? "pagina" : "pagina's"} die je niet kunt openen` });
  // Zonder aparte subitemkolommen geven items en subitems dezelfde regel: één keer is genoeg.
  return uses.filter((u, i) => uses.findIndex((x) => x.text === u.text) === i);
}

/** Na het verwijderen (in dezelfde transactie als het schema): regels weg, automatiseringen die het veld gebruikten uit. */
export async function afterPropertiesRemoved(tx: Tx, databaseId: string, ids: string[]) {
  if (!ids.length) return;
  await tx.delete(boardRules).where(and(eq(boardRules.pageId, databaseId), eq(boardRules.targetType, "column"), inArray(boardRules.targetId, ids)));
  for (const id of ids) {
    await tx
      .update(boardAutomations)
      .set({ enabled: false, updatedAt: new Date() })
      .where(and(eq(boardAutomations.enabled, true), autoUses(databaseId, id)));
  }
}
