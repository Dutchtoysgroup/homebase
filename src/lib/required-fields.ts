import type { DbSchema, Property, Props } from "./db-model";

/**
 * Verplichte velden bij nieuwe items (1.60). Per bord kies je kolommen die een nieuw item hoort te hebben (meestal
 * Eigenaar en Deadline). Het blijft een waarschuwing, geen blokkade: je kunt een item snel toevoegen en het daarna
 * invullen. Alleen items die ná het instellen zijn gemaakt tellen mee, anders kleurt een oud bord helemaal oranje.
 * Subitems tellen niet mee: de kolommen horen bij de items. Puur, voor het bord, de API en de tests.
 */

export const MAX_REQUIRED = 10;

/** Kolommen die je zelf invult (geen formule, samentelling, ID of automatische tijd/persoon, geen vinkje). */
const FILLABLE = new Set<Property["type"]>(["text", "number", "select", "multiSelect", "status", "date", "person", "url", "phone", "email", "place", "files", "relation"]);
export function canBeRequired(column: Property): boolean {
  return FILLABLE.has(column.type) && column.level !== "subitem";
}

export function isRequired(schema: DbSchema, columnId: string): boolean {
  return Boolean(schema.board?.required?.columns.includes(columnId));
}

/** De verplichte kolommen die (nog) bestaan, in kolomvolgorde. */
export function requiredColumns(schema: DbSchema): Property[] {
  const ids = new Set(schema.board?.required?.columns ?? []);
  return ids.size ? schema.properties.filter((p) => ids.has(p.id) && canBeRequired(p)) : [];
}

export function isEmptyValue(v: unknown): boolean {
  if (v === null || v === undefined || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return !(v as { start?: unknown }).start && !Object.values(v as object).some((x) => x !== null && x !== undefined && x !== "");
  return false;
}

/** Welke verplichte kolommen leeg zijn bij dit item (leeg als het item van vóór de regel is of een subitem is). */
export function missingRequired(schema: DbSchema, row: { props: Props; createdAt: string }, opts: { subitem?: boolean } = {}): Property[] {
  const req = schema.board?.required;
  if (!req?.columns.length || opts.subitem) return [];
  if (req.since && row.createdAt < req.since) return [];
  return requiredColumns(schema).filter((p) => isEmptyValue(row.props[p.id]));
}

/** De regel aan- of uitzetten voor één kolom. `now`: vanaf wanneer het telt (bij de eerste kolom). */
export function toggleRequired(schema: DbSchema, columnId: string, on: boolean, now: string): DbSchema {
  if (!schema.board) return schema;
  const cur = schema.board.required;
  const columns = new Set(cur?.columns ?? []);
  if (on) columns.add(columnId);
  else columns.delete(columnId);
  const list = [...columns].slice(0, MAX_REQUIRED);
  const { required: _r, ...board } = schema.board;
  return { ...schema, board: list.length ? { ...board, required: { columns: list, since: cur?.since && cur.columns.length ? cur.since : now } } : board };
}

/** "Eigenaar en Deadline" */
export function listNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} en ${names[names.length - 1]}`;
}
