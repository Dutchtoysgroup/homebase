/**
 * Uitgerekende velden: relatie-titels, samentellingen, formules, ID's en de automatische velden (gemaakt/bewerkt
 * om/door). Puur, zonder database of React: de browser rekent hiermee direct opnieuw als je iets wijzigt, de server
 * voor de API. Uitgerekende waarden komen in `props` van een kopie van de rij, zodat filteren, sorteren, groeperen
 * en tonen er gewoon mee werken.
 */
import { evaluate, FormulaError, parseFormula, stampIn, toText, type FValue, type Node } from "./formula";
import { firstOfType, isFinishedGroup, isSubitemRow, schemaForLevel, statusGroupOf, type DbSchema, type Option, type Property, type PropValue, type Props, type Row } from "./db-model";
import { noteDoneProperty } from "./notes-model";

const rowIndexCache = new WeakMap<Row[], Map<string, Row>>();
/** O(1)-opzoekkaart per rijen-array (gecacht per referentie). */
export function rowIndex(rows: Row[]): Map<string, Row> {
  let map = rowIndexCache.get(rows);
  if (!map) {
    map = new Map(rows.map((r) => [r.id, r]));
    rowIndexCache.set(rows, map);
  }
  return map;
}

const optionIndexCache = new WeakMap<Option[], Map<string, Option>>();
function optionIndex(options: Option[] | undefined): Map<string, Option> | null {
  if (!options?.length) return null;
  let map = optionIndexCache.get(options);
  if (!map) {
    map = new Map(options.map((o) => [o.id, o]));
    optionIndexCache.set(options, map);
  }
  return map;
}

/**
 * Is deze rij nog open? Met een statusveld: niet in de groep Klaar of Gestopt. Zonder status: het vinkje Klaar niet
 * aangevinkt (zoals bij to-do's). Een subitem kijkt naar zijn eigen statuskolom.
 */
export function isRowOpen(schema: DbSchema, props: Props): boolean {
  return isOpenAtLevel(schemaForLevel(schema, isSubitemRow(schema, props)), props);
}

/** Voor een reeks rijen waarvan de kolommen al op item- of subitemniveau zijn geselecteerd. */
export function isOpenAtLevel(scoped: DbSchema, props: Props): boolean {
  const status = firstOfType(scoped, "status");
  if (status) return !isFinishedGroup(statusGroupOf(status, props[status.id] ?? null));
  const box = noteDoneProperty(scoped);
  return !(box && props[box.id] === true);
}

/** De begindatum van een datumwaarde (ook van een formule die een datum geeft), anders null. */
const dateStart = (v: unknown): string | null =>
  v && typeof v === "object" && !Array.isArray(v) && typeof (v as { start?: unknown }).start === "string" ? (v as { start: string }).start : null;

export interface RelatedDb {
  id: string;
  title: string;
  schema: DbSchema;
  rows: Row[];
  /** Jij mag in die database een item aanmaken (vanuit de keuzelijst bij Bord koppelen). */
  canCreate?: boolean;
}

export interface ComputeContext {
  /** Gebruiker-id → naam. */
  people: Record<string, string>;
  /** Gekoppelde databases (via relatievelden), op id. Ontbreekt er een, dan heeft de gebruiker er geen toegang toe. */
  related: Record<string, RelatedDb>;
  now?: Date;
  /**
   * Tijdzone voor now(), today() en gemaakt/bewerkt om. De server (API, export) geeft "Europe/Amsterdam", want die
   * draait in UTC; de browser laat hem weg en gebruikt de eigen klok.
   */
  timeZone?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** ISO-tijd (UTC) naar lokale "JJJJ-MM-DDTUU:MM": in `timeZone` als die er is, anders op de eigen klok. */
export function localStamp(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (timeZone) return stampIn(d, timeZone, true).start;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatId(prop: Property, value: PropValue): string {
  if (typeof value !== "number") return "";
  return prop.idPrefix ? `${prop.idPrefix}-${value}` : String(value);
}

/** Een waarde zoals een mens hem leest: optienamen, personennamen, titels. Voor formules en samentellingen. */
export function readable(prop: Property | undefined, value: PropValue | undefined, ctx: ComputeContext): FValue {
  if (value === undefined || value === null) return prop?.type === "checkbox" ? false : null;
  if (!prop) return value as FValue;
  switch (prop.type) {
    case "select":
    case "status":
      return optionIndex(prop.options)?.get(String(value))?.name ?? null;
    case "multiSelect": {
      const idx = optionIndex(prop.options);
      if (!idx) return [];
      return (Array.isArray(value) ? value : []).map((id) => idx.get(String(id))?.name ?? "").filter(Boolean);
    }
    case "person":
    case "createdBy":
    case "lastEditedBy":
      return (Array.isArray(value) ? value : []).map((id) => ctx.people[id] ?? "Onbekend");
    case "relation": {
      const rel = prop.relation && ctx.related[prop.relation.databaseId];
      const ids = Array.isArray(value) ? value : [];
      // Geen toegang tot de gekoppelde database: alleen dat er iets gekoppeld is. Wel toegang: alleen wat er (nog) is;
      // een verwijderde (of voor jou verborgen) rij telt niet mee, net als in de samentelling "aantal".
      if (!rel) return ids.map(() => "…");
      const byId = rowIndex(rel.rows);
      return ids.flatMap((id) => {
        const r = byId.get(id);
        return r ? [r.title || "Naamloos"] : [];
      });
    }
    default:
      return value as FValue;
  }
}

function toProp(v: FValue): PropValue {
  if (v === null || typeof v === "number" || typeof v === "string" || typeof v === "boolean") return Number.isNaN(v) ? null : v;
  if (Array.isArray(v)) return v.map((x) => toText(x));
  return v.end ? { start: v.start, end: v.end } : { start: v.start };
}

/** Subitems per hoofditem, voor een samentelling via de subitemrelatie. */
type ChildrenOf = (rel: RelatedDb, propId: string, parentId: string) => Row[];

// Alle samentellingen op dezelfde relatie lezen per rij dezelfde koppelingen.
// Bewaar alleen die ene rij. De volgende berekening kan andere leesrechten hebben.
function relatedReader(rel: RelatedDb, prop: Property, childrenOf: ChildrenOf) {
  const byId = rowIndex(rel.rows);
  let current: Props | undefined;
  let linked: Row[] = [];
  let open: Row[] | undefined;
  return (id: string, props: Props, onlyOpen?: boolean) => {
    if (props !== current) {
      current = props;
      open = undefined;
      const ids = (props[prop.id] as string[] | undefined) ?? [];
      if (prop.subitems && !ids.length) {
        // Op het hoofditem wijst de relatie omgekeerd naar zijn subitems.
        linked = childrenOf(rel, prop.id, id);
      } else {
        linked = [];
        for (const key of ids) {
          const row = byId.get(key);
          if (row) linked.push(row);
        }
      }
    }
    if (!onlyOpen) return linked;
    return open ??= linked.filter((r) => isRowOpen(rel.schema, r.props));
  };
}

function rollupValue(cfg: NonNullable<Property["rollup"]>, linked: Row[], target: Property | undefined, ctx: ComputeContext): PropValue {
  if (cfg.fn === "count") return linked.length;
  const values = linked.map((r) => (cfg.target === "title" ? r.title : readable(target, r.props[cfg.target], ctx)));
  switch (cfg.fn) {
    case "countNotEmpty": return values.filter((v) => !(v === null || v === "" || v === false || (Array.isArray(v) && !v.length))).length;
    case "percentChecked": return linked.length ? Math.round((values.filter((v) => v === true).length / linked.length) * 100) : null;
    case "list": return [...new Set(values.flatMap((v) => (Array.isArray(v) ? v : [v])).map((v) => toText(v)).filter(Boolean))];
  }

  // Min en max hebben alleen de uiterste waarde nodig. Getallen blijven
  // voorgaan op datums, ook bij formulekolommen met verschillende uitkomsten.
  let number: number | null = null, date: string | null = null, count = 0;
  const extreme = cfg.fn === "min" || cfg.fn === "max";
  for (const value of values) {
    if (extreme && !count) {
      const start = dateStart(value);
      if (start !== null && (date === null || (cfg.fn === "min" ? start < date : start > date))) date = start;
    }
    for (const n of Array.isArray(value) ? value : [value]) {
      if (typeof n !== "number") continue;
      count++;
      if (cfg.fn === "min") number = Math.min(number ?? Infinity, n);
      else if (cfg.fn === "max") number = Math.max(number ?? -Infinity, n);
      else number = (number ?? 0) + n;
    }
  }
  if (cfg.fn === "sum") return number ?? 0;
  if (cfg.fn === "average") return number === null ? null : Math.round((number / count) * 100) / 100;
  return number ?? (date === null ? null : { start: date });
}

export interface ComputeResult {
  rows: Row[];
  /** Fouten per formuleveld (veld-id → melding), zoals een tikfout in de formule. */
  errors: Record<string, string>;
}

/** Vult de uitgerekende velden in voor alle rijen. Rijen zonder uitgerekende velden blijven hetzelfde object. */
export function computeRows(rows: Row[], schema: DbSchema, ctx: ComputeContext): ComputeResult {
  const computed = schema.properties.filter((p) => ["rollup", "formula", "createdTime", "lastEditedTime", "createdBy", "lastEditedBy", "completedTime"].includes(p.type));
  const errors: Record<string, string> = {};
  if (!computed.length) return { rows, errors };

  const formulas = computed.filter((p) => p.type === "formula");
  const parsed = new Map<string, Node>();
  for (const p of formulas) {
    try {
      parsed.set(p.id, parseFormula(p.formula?.expression ?? ""));
    } catch (e) {
      errors[p.id] = e instanceof FormulaError ? e.message : "De formule klopt niet.";
    }
  }
  const byName = new Map(parsed.size ? schema.properties.map((p) => [p.name.toLowerCase(), p] as const) : []);

  // Gekoppelde databases met hun eigen uitgerekende velden (formules, gemaakt/bewerkt), zodat een samentelling ook
  // over een formule kan. Eén niveau diep: samentellingen dáár blijven leeg (zo kunnen twee databases die elkaar
  // samentellen niet eindeloos doorrekenen).
  const relatedContext: ComputeContext = { ...ctx, related: {} };
  const relatedCache = new Map<string, RelatedDb>();
  const relatedOf = (id: string): RelatedDb | undefined => {
    const rel = ctx.related[id];
    if (!rel) return undefined;
    let hit = relatedCache.get(id);
    if (!hit) {
      hit = { ...rel, rows: computeRows(rel.rows, rel.schema, relatedContext).rows };
      relatedCache.set(id, hit);
    }
    return hit;
  };

  const childIndex = new Map<string, Map<string, Row[]>>();
  const childrenOf: ChildrenOf = (rel, propId, parentId) => {
    const key = `${rel.id}:${propId}`;
    let index = childIndex.get(key);
    if (!index) {
      index = new Map();
      for (const r of rel.rows) {
        const v = r.props[propId];
        const parent = Array.isArray(v) && typeof v[0] === "string" ? v[0] : null;
        if (parent && parent !== r.id) {
          let list = index.get(parent);
          if (!list) index.set(parent, (list = []));
          list.push(r);
        }
      }
      childIndex.set(key, index);
    }
    return index.get(parentId) ?? [];
  };

  if (!rows.length) return { rows, errors };
  const readers = new Map<Property, ReturnType<typeof relatedReader>>();
  const rollups = new Map<Property, (id: string, props: Props) => PropValue>();
  for (const p of computed) {
    const cfg = p.rollup;
    if (p.type !== "rollup" || !cfg) continue;
    const field = schema.properties.find((f) => f.id === cfg.relation && f.type === "relation");
    const rel = field?.relation && relatedOf(field.relation.databaseId);
    if (!field || !rel) continue;
    const read = readers.get(field) ?? relatedReader(rel, field, childrenOf);
    readers.set(field, read);
    const target = cfg.target === "title" ? undefined : rel.schema.properties.find((f) => f.id === cfg.target);
    rollups.set(p, (id, props) => rollupValue(cfg, read(id, props, cfg.onlyOpen), target, relatedContext));
  }

  const out = rows.map((row) => {
    const props: Props = { ...row.props };
    for (const p of computed) {
      if (p.type === "createdTime") props[p.id] = { start: localStamp(row.createdAt, ctx.timeZone) };
      else if (p.type === "lastEditedTime") props[p.id] = { start: localStamp(row.updatedAt, ctx.timeZone) };
      else if (p.type === "createdBy") props[p.id] = row.createdBy ? [row.createdBy] : [];
      else if (p.type === "lastEditedBy") props[p.id] = row.updatedBy ? [row.updatedBy] : [];
      // Afgerond op (R55): het tijdstip staat bij de rij (door de server gezet), hier in de tijdzone van de lezer.
      else if (p.type === "completedTime") props[p.id] = typeof row.props[p.id] === "string" ? { start: localStamp(row.props[p.id] as string, ctx.timeZone) } : null;
      else if (p.type === "rollup") props[p.id] = rollups.get(p)?.(row.id, props) ?? null;
    }
    // Formules als laatste, op aanvraag en met bewaking tegen kringverwijzingen.
    if (!parsed.size) return { ...row, props };
    const busy = new Set<string>();
    const done = new Set<string>();
    const formulaValue = (p: Property): PropValue => {
      if (done.has(p.id)) return props[p.id] ?? null;
      const node = parsed.get(p.id);
      if (!node) return null;
      if (busy.has(p.id)) {
        errors[p.id] = "Deze formule verwijst (via een andere formule) naar zichzelf.";
        return null;
      }
      busy.add(p.id);
      let value: PropValue = null;
      try {
        value = toProp(
          evaluate(node, {
            now: ctx.now,
            timeZone: ctx.timeZone,
            prop: (name) => {
              const target = byName.get(name.toLowerCase());
              if (!target) {
                if (["naam", "titel", "title", "name"].includes(name.toLowerCase())) return row.title;
                throw new FormulaError(`Er is geen kolom "${name}".`);
              }
              if (target.type === "formula") return readable(target, formulaValue(target), ctx);
              return readable(target, props[target.id], ctx);
            },
          }),
        );
      } catch (e) {
        value = null;
        if (!(e instanceof FormulaError)) throw e;
        // Een fout in één rij (bijvoorbeeld een leeg getal) is geen fout in de formule zelf: alleen deze cel leeg.
        if (/naar zichzelf|geen kolom|Onbekende functie|verwacht/.test(e.message)) errors[p.id] = e.message;
      }
      busy.delete(p.id);
      done.add(p.id);
      props[p.id] = value;
      return value;
    };
    for (const p of formulas) formulaValue(p);
    return { ...row, props };
  });
  return { rows: out, errors };
}

/** Volgend ID-nummer voor een nieuwe rij. */
export function nextIdNumber(rows: { props: Props }[], prop: Property): number {
  let max = 0;
  for (const r of rows) {
    const v = r.props[prop.id];
    if (typeof v === "number" && v > max) max = v;
  }
  return max + 1;
}
