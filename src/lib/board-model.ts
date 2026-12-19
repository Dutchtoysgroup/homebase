/**
 * Borden in de stijl van Monday. Pure functies zonder database of React, zodat ze in de browser én op de server
 * werken en los te testen zijn.
 *
 * Een bord is een database (kind "database") met `schema.board`. De groepen van het bord zijn de keuzes van één vast
 * keuzeveld (`board.groupProperty`), zodat tabellen, de API en Notities & taken gewoon blijven werken.
 *
 * Rechten binnen een bord (bovenop het delen van het bord zelf):
 * - Per kolom en per groep kun je beperken wie hem ziet (`viewers`) en wie hem mag aanpassen (`editors`).
 * - `null` = geen beperking: iedereen met toegang tot het bord ziet hem, iedereen die het bord mag bewerken past hem aan.
 * - Wat je niet mag zien, mag je ook niet aanpassen; `editors` geldt dus alleen voor wie hem ook ziet.
 * - Wie volledige toegang tot het bord heeft, ziet en bewerkt alles en beheert de regels.
 * - Een verborgen kolom of groep verdwijnt op de server uit alles wat je krijgt (schema, rijen, API, zoeken, taken).
 */
import { withOneDeadline, type DbSchema, type Option, type Property, type Props, type Row } from "./db-model";

export const RULE_TARGETS = ["column", "group"] as const;
export type RuleTarget = (typeof RULE_TARGETS)[number];

export interface BoardRule {
  targetType: RuleTarget;
  /** Veld-id (kolom) of optie-id van het groepsveld (groep). */
  targetId: string;
  /** Wie hem mag zien. null = iedereen met toegang tot het bord. */
  viewers: string[] | null;
  /** Wie hem mag aanpassen. null = iedereen die het bord mag bewerken (en hem ziet). */
  editors: string[] | null;
}

/** Wat één gebruiker binnen een bord mag. */
export interface BoardPerms {
  /** Volledige toegang: ziet alles, past alles aan en beheert de regels. */
  manage: boolean;
  hiddenColumns: Set<string>;
  readOnlyColumns: Set<string>;
  hiddenGroups: Set<string>;
  readOnlyGroups: Set<string>;
}

export const NO_LIMITS: BoardPerms = {
  manage: true,
  hiddenColumns: new Set(),
  readOnlyColumns: new Set(),
  hiddenGroups: new Set(),
  readOnlyGroups: new Set(),
};

export function isBoard(schema: unknown): schema is DbSchema & { board: { groupProperty: string } } {
  const b = (schema as { board?: { groupProperty?: unknown } } | null)?.board;
  return Boolean(b && typeof b.groupProperty === "string");
}

export function groupPropertyOf(schema: DbSchema): Property | undefined {
  return schema.board ? schema.properties.find((p) => p.id === schema.board!.groupProperty) : undefined;
}

/** De groep (optie-id) van een item, of "" als het in geen (bestaande) groep zit. */
export function groupOf(schema: DbSchema, props: Props | null | undefined): string {
  const gp = groupPropertyOf(schema);
  const v = gp ? props?.[gp.id] : null;
  return typeof v === "string" ? v : "";
}

export function resolveBoardPerms(rules: BoardRule[], userId: string, manage: boolean): BoardPerms {
  if (manage) return NO_LIMITS;
  const perms: BoardPerms = { manage: false, hiddenColumns: new Set(), readOnlyColumns: new Set(), hiddenGroups: new Set(), readOnlyGroups: new Set() };
  for (const r of rules) {
    const hidden = r.viewers !== null && !r.viewers.includes(userId);
    const readOnly = hidden || (r.editors !== null && !r.editors.includes(userId));
    const [h, ro] = r.targetType === "column" ? [perms.hiddenColumns, perms.readOnlyColumns] : [perms.hiddenGroups, perms.readOnlyGroups];
    if (hidden) h.add(r.targetId);
    if (readOnly) ro.add(r.targetId);
  }
  return perms;
}

export function hasLimits(perms: BoardPerms) {
  return !perms.manage && (perms.hiddenColumns.size > 0 || perms.readOnlyColumns.size > 0 || perms.hiddenGroups.size > 0 || perms.readOnlyGroups.size > 0);
}

/** Kan deze gebruiker dit item zien? */
export function canSeeRow(schema: DbSchema, perms: BoardPerms, props: Props | null | undefined) {
  if (perms.manage || !schema.board) return true;
  const g = groupOf(schema, props);
  return !g || !perms.hiddenGroups.has(g);
}

/** Verwijzingen naar velden die je niet ziet, uit een filter-, sorteer- of kleurlijst halen. */
const keep = <T extends { property: string }>(list: T[] | undefined, hidden: Set<string>) => list?.filter((x) => !hidden.has(x.property));

/** Het schema zoals deze gebruiker het mag zien: zonder verborgen kolommen en verborgen groepen. */
export function redactSchema(schema: DbSchema, perms: BoardPerms): DbSchema {
  if (!schema.board || perms.manage) return schema;
  const hidden = perms.hiddenColumns;
  const gp = schema.board.groupProperty;
  return {
    ...schema,
    properties: schema.properties
      .filter((p) => !hidden.has(p.id))
      .map((p) => (p.id === gp ? { ...p, options: (p.options ?? []).filter((o) => !perms.hiddenGroups.has(o.id)) } : p))
      // Een samentelling of formule mag niet verklappen wat er in een verborgen kolom staat.
      .filter((p) => !(p.type === "rollup" && p.rollup && hidden.has(p.rollup.relation))),
    templates: schema.templates?.map((t) => ({ ...t, props: Object.fromEntries(Object.entries(t.props).filter(([k]) => !hidden.has(k))) })),
    viewTrash: schema.viewTrash?.filter((v) => !v.sorts?.some(s => s.subitemProperty && hidden.has(s.subitemProperty)) && ![...(v.filters ?? []), ...(v.sorts ?? []), ...(v.colorRules ?? [])].some((x) => hidden.has(x.property)) && !(v.visible ?? []).some((id) => hidden.has(id))),
    views: schema.views.map((v) => ({
      ...v,
      filters: keep(v.filters, hidden) ?? [],
      sorts: (keep(v.sorts, hidden) ?? []).map(s =>
        s.subitemProperty && hidden.has(s.subitemProperty) ? { property: s.property, dir: s.dir } : s),
      colorRules: keep(v.colorRules, hidden),
      visible: v.visible?.filter((id) => !hidden.has(id)),
      groupBy: v.groupBy && hidden.has(v.groupBy) ? null : v.groupBy,
      dateProperty: v.dateProperty && hidden.has(v.dateProperty) ? null : v.dateProperty,
    })),
  };
}

/** Waarden zonder verborgen kolommen. */
export function redactProps(props: Props, perms: BoardPerms): Props {
  if (perms.manage || !perms.hiddenColumns.size) return props;
  return Object.fromEntries(Object.entries(props).filter(([k]) => !perms.hiddenColumns.has(k)));
}

/** Items zoals deze gebruiker ze mag zien: zonder items in verborgen groepen, zonder waarden van verborgen kolommen. */
export function redactRows(all: Row[], schema: DbSchema, perms: BoardPerms): Row[] {
  const rows = all.map((r) => {
    const props = withOneDeadline(schema, r.props);
    return props === r.props ? r : { ...r, props };
  });
  if (!schema.board || perms.manage || (!perms.hiddenGroups.size && !perms.hiddenColumns.size)) return rows;
  const visible = perms.hiddenGroups.size ? rows.filter((r) => canSeeRow(schema, perms, r.props)) : rows;
  return perms.hiddenColumns.size ? visible.map((r) => ({ ...r, props: redactProps(r.props, perms) })) : visible;
}

export class BoardPermissionError extends Error {}

/**
 * Controleert een wijziging van een item. `currentGroup` is de groep waar het item nu in zit (null bij een nieuw item).
 * Gooit BoardPermissionError met een uitleg in gewone taal.
 */
export function checkItemChange(schema: DbSchema, perms: BoardPerms, changed: Props, currentGroup: string | null) {
  if (!schema.board || perms.manage) return;
  const gp = schema.board.groupProperty;
  for (const key of Object.keys(changed)) {
    if (key === gp) continue;
    if (perms.readOnlyColumns.has(key)) {
      const name = perms.hiddenColumns.has(key) ? "deze kolom" : `"${schema.properties.find((p) => p.id === key)?.name ?? key}"`;
      throw new BoardPermissionError(`Je mag ${name} niet aanpassen.`);
    }
  }
  if (currentGroup && perms.readOnlyGroups.has(currentGroup)) throw new BoardPermissionError("Je mag items in deze groep niet aanpassen.");
  if (gp in changed) {
    const target = typeof changed[gp] === "string" ? (changed[gp] as string) : "";
    if (target && perms.readOnlyGroups.has(target)) throw new BoardPermissionError("Je mag geen items in die groep zetten.");
  }
}

/**
 * Hoe een item op dit bord heet (2.1): de eigen naam ("campagne"), anders "item". `cap` met hoofdletter, voor
 * kopjes en knoppen. Met "toevoegen" erachter, zodat het voor de-woorden en het-woorden goed loopt.
 */
export function itemNameOf(schema: Pick<DbSchema, "board">): { name: string; cap: string; custom: boolean } {
  const own = schema.board?.itemName?.trim();
  const name = own || "item";
  return { name, cap: name.charAt(0).toUpperCase() + name.slice(1), custom: Boolean(own) };
}

/**
 * Een schema dat iemand zonder volledige toegang opslaat, samenvoegen met het huidige. Hij kreeg een schema zonder
 * zijn verborgen kolommen en groepen; die mogen bij opslaan niet verdwijnen. Kolommen en groepen waar een regel op
 * staat, mag alleen iemand met volledige toegang anders inrichten: daarvan blijft de huidige versie staan.
 */
export function mergeBoardSchema(current: DbSchema, incoming: DbSchema, perms: BoardPerms, protectedColumns: Set<string>, protectedGroups: Set<string>): DbSchema {
  if (!current.board) return incoming;
  // De groepkolom verandert hier niet; de kolombreedtes (R20) en de deadlinekolom (een datumkolom, 2.3) wel. Zonder
  // bord in wat binnenkomt (een oudere aanroep) blijft alles staan.
  const { widths: _oldWidths, dueProperty: _oldDue, itemName: _oldName, required: _oldRequired, ...fixed } = current.board;
  const widths = incoming.board ? incoming.board.widths : current.board.widths;
  const itemName = incoming.board ? incoming.board.itemName : current.board.itemName;
  const wantedDue = incoming.board ? incoming.board.dueProperty : current.board.dueProperty;
  const dueProperty = wantedDue && incoming.properties.some((p) => p.id === wantedDue && p.type === "date") ? wantedDue : undefined;
  // Verplichte velden (1.60): alleen kolommen die (nog) bestaan.
  const wantedRequired = incoming.board ? incoming.board.required : current.board.required;
  const requiredCols = wantedRequired?.columns.filter((id) => incoming.properties.some((p) => p.id === id)) ?? [];
  const required = wantedRequired && requiredCols.length ? { ...wantedRequired, columns: requiredCols } : undefined;
  const board = { ...fixed, ...(dueProperty ? { dueProperty } : {}), ...(widths ? { widths } : {}), ...(itemName ? { itemName } : {}), ...(required ? { required } : {}) };
  if (perms.manage) return { ...incoming, board };
  const gp = board.groupProperty;
  const curById = new Map(current.properties.map((p) => [p.id, p]));
  const incomingIds = new Set(incoming.properties.map((p) => p.id));

  const merged: Property[] = incoming.properties
    .map((p) => {
      const cur = curById.get(p.id);
      if (p.id === gp && cur) return { ...p, type: cur.type, options: mergeGroups(cur, p, perms, protectedGroups) };
      return cur && protectedColumns.has(p.id) ? cur : p;
    })
    .filter((p) => !perms.hiddenColumns.has(p.id));

  // Weggehaalde kolommen met een regel en kolommen die hij niet ziet komen terug, op hun oude plek.
  current.properties.forEach((p, i) => {
    const mustStay = p.id === gp || perms.hiddenColumns.has(p.id) || protectedColumns.has(p.id);
    if (!mustStay || incomingIds.has(p.id) && !perms.hiddenColumns.has(p.id)) return;
    if (merged.some((m) => m.id === p.id)) return;
    merged.splice(Math.min(i, merged.length), 0, p);
  });

  // Weergaven: verwijzingen naar verborgen kolommen weer terugzetten zoals ze waren.
  const views = incoming.views.map((v) => {
    const old = current.views.find((o) => o.id === v.id);
    if (!old || !perms.hiddenColumns.size) return v;
    const back = <T extends { property: string }>(a: T[] | undefined, b: T[] | undefined) => [...(a ?? []), ...(b ?? []).filter((x) => perms.hiddenColumns.has(x.property))];
    return {
      ...v,
      filters: back(v.filters, old.filters),
      sorts: back(v.sorts.map(s => {
        const previous = old.sorts.find(o => o.property === s.property)?.subitemProperty;
        return previous && perms.hiddenColumns.has(previous) ? { ...s, subitemProperty: previous } : s;
      }), old.sorts),
      colorRules: old.colorRules || v.colorRules ? back(v.colorRules, old.colorRules) : undefined,
      visible: v.visible ? [...v.visible, ...(old.visible ?? []).filter((id) => perms.hiddenColumns.has(id))] : v.visible,
      groupBy: v.groupBy ?? (old.groupBy && perms.hiddenColumns.has(old.groupBy) ? old.groupBy : v.groupBy),
      dateProperty: v.dateProperty ?? (old.dateProperty && perms.hiddenColumns.has(old.dateProperty) ? old.dateProperty : v.dateProperty),
    };
  });
  return { ...incoming, properties: merged, views, board, locked: current.locked, viewTrash: incoming.viewTrash };
}

function mergeGroups(cur: Property, next: Property, perms: BoardPerms, protectedGroups: Set<string>) {
  const curOpts = cur.options ?? [];
  const out = (next.options ?? [])
    .filter((o) => !perms.hiddenGroups.has(o.id))
    .map((o) => (protectedGroups.has(o.id) ? (curOpts.find((c) => c.id === o.id) ?? o) : o));
  curOpts.forEach((o, i) => {
    const mustStay = perms.hiddenGroups.has(o.id) || protectedGroups.has(o.id);
    if (mustStay && !out.some((x) => x.id === o.id)) out.splice(Math.min(i, out.length), 0, o);
  });
  return out;
}

/** Een regel die niets beperkt, hoeft niet bewaard te worden. */
export function isEmptyRule(r: Pick<BoardRule, "viewers" | "editors">) {
  return r.viewers === null && r.editors === null;
}

/** Zet een groep op de plek van de doelgroep. Archief en beschermde groepen houden hun plaats. */
export function moveGroup(groups: Option[], from: string, to: string, locked: readonly string[] = []): Option[] {
  const movable = (g: Option) => !g.archive && !locked.includes(g.id);
  const order = groups.filter(movable);
  const a = order.findIndex(g => g.id === from);
  const b = order.findIndex(g => g.id === to);
  if (a < 0 || b < 0 || a === b) return groups;
  order.splice(b, 0, ...order.splice(a, 1));
  let i = 0;
  return groups.map(g => movable(g) ? order[i++]! : g);
}
