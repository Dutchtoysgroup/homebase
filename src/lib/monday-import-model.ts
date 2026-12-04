import { COLORS, newId, standardStatusOptions, type Color, type DateValue, type DbSchema, type Option, type Property, type PropertyType, type PropValue } from "./db-model";
import { parseCellText, parseDateText } from "./grid-model";
import { excelDate, type Cell, type Sheet } from "./xlsx";

/**
 * Import uit Monday (plan 6.3, R3). Monday mag niet via de API, dus we lezen de Excel-export van een bord. Die ziet er
 * zo uit: bovenaan de naam van het bord; per groep een regel met de groepnaam, een kopregel (Name, Subitems, Person,
 * Status, …) en de items. Heeft een item subitems, dan volgt er een eigen kopregel die één kolom inspringt, met de
 * subitems daaronder. Met *updates meenemen* staat er een tweede blad met de updates.
 *
 * Dit bestand is puur: het leest de bladen, stelt per kolom een soort voor, en maakt er een schema en rijen van. Het
 * ophalen van bijlagen en het opslaan doet src/lib/monday-import.ts.
 */

export interface MondayRow {
  name: string;
  /** De cellen, op kolomnummer (zoals in de kopregel). */
  cells: Cell[];
}
export interface MondayItem extends MondayRow {
  group: string;
  subitems: MondayRow[];
}
export interface MondayUpdate {
  itemName: string;
  itemId?: string;
  author: string;
  date: string | null;
  text: string;
}
export interface MondayBoard {
  title: string;
  groups: string[];
  /** De kopregel van de items (kolom 0 is de naam) en die van de subitems (relatief aan hun inspringing). */
  headers: string[];
  subHeaders: string[];
  items: MondayItem[];
  updates: MondayUpdate[];
}

export class MondayFormatError extends Error {}

const text = (c: Cell | undefined): string => (c === null || c === undefined ? "" : String(c).trim());
const NAME_HEADERS = new Set(["name", "naam", "item", "item name", "itemnaam", "subitem", "subitems name"]);
const isNameHeader = (c: Cell | undefined) => NAME_HEADERS.has(text(c).toLowerCase());
const filled = (row: Cell[]) => row.map((c, i) => [i, text(c)] as const).filter(([, v]) => v);

/** De bladen van een Monday-export lezen. Gooit MondayFormatError als het er niet op lijkt. */
export function parseMondayExport(sheets: Sheet[]): MondayBoard {
  const main = sheets.find((s) => s.rows.some((r) => isNameHeader(r[0]))) ?? sheets[0];
  if (!main) throw new MondayFormatError("Het bestand is leeg.");
  const rows = main.rows;
  let title = "";
  let headers: string[] | null = null;
  let subHeaders: string[] = [];
  let subOffset = -1;
  let group = "";
  const groups: string[] = [];
  const items: MondayItem[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const cells = filled(row);
    if (!cells.length) {
      subOffset = -1;
      continue;
    }
    const [firstCol] = cells[0]!;
    // Kopregel van items (naam in kolom 0) of subitems (naam ingesprongen).
    const nameAt = row.findIndex((c, j) => j <= 2 && isNameHeader(c));
    const subLabel = nameAt > 0 && text(row[nameAt - 1]).toLowerCase() === "subitems" && firstCol === nameAt - 1;
    if (nameAt >= 0 && cells.length >= 2 && (nameAt === firstCol || subLabel)) {
      if (nameAt === 0) {
        headers = row.map(text);
        subOffset = -1;
      } else {
        subOffset = nameAt;
        subHeaders = row.slice(nameAt).map(text);
      }
      continue;
    }
    // Eén cel in kolom 0, en de volgende gevulde regel is een kopregel: een groep (of, vóór de eerste groep, de bordnaam).
    if (cells.length === 1 && firstCol === 0) {
      const next = rows.slice(i + 1).find((r) => filled(r).length);
      if (next && isNameHeader(next[0])) {
        group = cells[0]![1];
        if (!groups.includes(group)) groups.push(group);
        continue;
      }
      if (!headers && !title) {
        title = cells[0]![1];
        continue;
      }
    }
    if (!headers) {
      if (!title) title = cells[0]![1];
      continue;
    }
    // Subitem: leeg tot de inspringing.
    if (subOffset > 0 && firstCol >= subOffset && items.length) {
      const sub = row.slice(subOffset);
      if (text(sub[0])) items.at(-1)!.subitems.push({ name: text(sub[0]), cells: sub });
      continue;
    }
    if (firstCol === 0) {
      subOffset = -1;
      if (!group) {
        group = "Items";
        groups.push(group);
      }
      items.push({ name: text(row[0]), cells: row, group, subitems: [] });
    }
  }
  if (!headers) throw new MondayFormatError("Dit lijkt geen Monday-export: er staat geen kopregel met Name in. Exporteer het bord in Monday via ••• › Export board to Excel.");
  return { title: title || main.name, groups, headers, subHeaders, items, updates: parseUpdates(sheets.filter((s) => s !== main)) };
}

/** Het blad met updates (als je die meenam bij exporteren). Herkent Engelse en Nederlandse kopjes. */
function parseUpdates(sheets: Sheet[]): MondayUpdate[] {
  for (const s of sheets) {
    const hi = s.rows.findIndex((r) => r.some((c) => /^(update content|update|inhoud|content)$/i.test(text(c))));
    if (hi < 0) continue;
    const h = (s.rows[hi] ?? []).map((c) => text(c).toLowerCase());
    const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
    const cItem = col("item name", "name", "item", "naam");
    const cId = col("item id", "pulse id");
    const cUser = col("user", "author", "created by", "gebruiker", "auteur");
    const cDate = col("created at", "date", "datum", "aangemaakt");
    const cText = col("update content", "update", "inhoud", "content");
    if (cText < 0 || (cItem < 0 && cId < 0)) continue;
    return s.rows.slice(hi + 1).flatMap((r) => {
      const body = text(r[cText]);
      if (!body) return [];
      const d = cDate >= 0 ? r[cDate] : null;
      return [{
        itemName: cItem >= 0 ? text(r[cItem]) : "",
        ...(cId >= 0 && text(r[cId]) ? { itemId: text(r[cId]) } : {}),
        author: cUser >= 0 ? text(r[cUser]) : "",
        date: typeof d === "number" ? excelDate(d) : text(d) || null,
        text: body.slice(0, 20_000),
      }];
    });
  }
  return [];
}

// ---------------------------------------------------------------------------------------------
// Soort per kolom
// ---------------------------------------------------------------------------------------------

export type ImportType = Extract<PropertyType, "text" | "number" | "date" | "status" | "select" | "multiSelect" | "person" | "files" | "url" | "email" | "phone" | "checkbox"> | "skip";
export const IMPORT_TYPES: ImportType[] = ["text", "status", "select", "multiSelect", "person", "date", "number", "files", "url", "email", "phone", "checkbox", "skip"];

export interface ColumnPlan {
  /** Kolomnummer in de export (bij subitems: na de inspringing). */
  index: number;
  name: string;
  type: ImportType;
  /** Een paar voorbeeldwaarden voor het scherm. */
  samples: string[];
}

/** Kolommen die Monday zelf bijhoudt of die elders al in zitten: niet overnemen. */
const SKIP = /^(subitems|item id|pulse id|creation log|created by|created at|last updated|aangemaakt|laatst bijgewerkt|formula|formule|auto number|mirror|monday doc)$/i;
const FILE_URL = /^https?:\/\/\S+$/i;
const RANGE = /^(.+?)\s+-\s+(.+)$/;

export function cellString(c: Cell | undefined, type?: ImportType): string {
  if (typeof c === "number" && type === "date") return excelDate(c);
  return text(c);
}

/** Een datum of periode uit Monday ("2026-12-01", "2026-12-01 - 2026-12-12", een Excel-getal). */
export function parseMondayDate(c: Cell | undefined): DateValue | null {
  if (typeof c === "number") return c > 20000 && c < 80000 ? { start: excelDate(c) } : null;
  const s = text(c);
  if (!s) return null;
  const range = RANGE.exec(s);
  if (range) {
    const a = parseDateText(range[1]!);
    const b = parseDateText(range[2]!);
    if (a && b) return b.start > a.start ? { start: a.start, end: b.start } : a;
  }
  return parseDateText(s);
}

/** Welke soort een kolom waarschijnlijk is, op de naam en de waarden. */
export function guessType(name: string, values: Cell[]): ImportType {
  const n = name.trim().toLowerCase();
  if (SKIP.test(n)) return "skip";
  const vals = values.map((v) => text(v)).filter(Boolean);
  if (/^(person|people|owner|eigenaar|persoon|personen|assignee|toegewezen|verantwoordelijke)/.test(n)) return "person";
  if (/^(files?|bestanden|bijlagen?|attachments?)$/.test(n)) return "files";
  if (/status/.test(n)) return "status";
  if (/^(e-?mail)$/.test(n)) return "email";
  if (/^(phone|telefoon)$/.test(n)) return "phone";
  if (!vals.length) return /date|datum|deadline|timeline|tijdlijn|looptijd/.test(n) ? "date" : "text";
  const share = (test: (v: Cell) => boolean) => values.filter((v) => text(v)).filter(test).length / vals.length;
  if (share((v) => !!parseMondayDate(v) && (typeof v !== "number" || /date|datum|deadline|timeline|tijdlijn|looptijd/.test(n))) >= 0.9) return "date";
  if (share((v) => typeof v === "number" || /^-?[\d.,]+$/.test(text(v))) >= 0.9) return "number";
  if (share((v) => text(v).split(/,\s*/).every((x) => FILE_URL.test(x) && /monday|amazonaws|files/i.test(x))) >= 0.8) return "files";
  if (share((v) => FILE_URL.test(text(v)) || / - https?:\/\//.test(text(v))) >= 0.8) return "url";
  if (share((v) => /^(v|x|true|false|checked|ja|nee)$/i.test(text(v))) >= 0.9) return "checkbox";
  // Een keuze als dezelfde waarden terugkomen (anders is het gewoon tekst).
  const multi = vals.some((v) => v.includes(", "));
  const parts = vals.flatMap((v) => (multi ? v.split(/,\s*/) : [v]));
  const distinct = new Set(parts);
  if (distinct.size < parts.length && distinct.size <= Math.max(12, vals.length / 4) && parts.every((v) => v.length <= 60)) return multi ? "multiSelect" : "select";
  return "text";
}

/** Het voorstel per kolom, voor items en subitems. */
export function planColumns(board: MondayBoard): { columns: ColumnPlan[]; subColumns: ColumnPlan[] } {
  const plan = (headers: string[], rows: MondayRow[]): ColumnPlan[] =>
    headers.flatMap((name, index) => {
      if (index === 0 || !name) return [];
      const values = rows.map((r) => r.cells[index] ?? null);
      const type = guessType(name, values);
      const samples = [...new Set(values.map((v) => cellString(v, type)).filter(Boolean))].slice(0, 3).map((s) => s.slice(0, 60));
      return [{ index, name: name.slice(0, 100), type, samples }];
    });
  return { columns: plan(board.headers, board.items), subColumns: plan(board.subHeaders, board.items.flatMap((i) => i.subitems)) };
}

// ---------------------------------------------------------------------------------------------
// Schema en rijen
// ---------------------------------------------------------------------------------------------

const DONE = /^(done|klaar|afgerond|volledig afgerond|live|gereed|completed?|finished|gedaan)$/i;
const DOING = /^(working on it|in de maak|bezig|in progress|in uitvoering|doorlopend)$/i;
const STUCK = /^(stuck|vastgelopen|geblokkeerd|blocked)$/i;
const CLOSED = /^(geannuleerd|cancell?ed|vervallen)$/i;

function statusOption(name: string, i: number): Option {
  if (DONE.test(name)) return { id: newId("o"), name, color: "green", group: "done" };
  if (DOING.test(name)) return { id: newId("o"), name, color: "orange", group: "doing" };
  if (STUCK.test(name)) return { id: newId("o"), name, color: "red", group: "doing" };
  if (CLOSED.test(name)) return { id: newId("o"), name, color: "gray", group: "closed" };
  const palette = COLORS.filter((c) => c !== "gray");
  return { id: newId("o"), name, color: palette[i % palette.length] as Color, group: "todo" };
}

/** Keuzes voor een kolom: bij een status de standaardstatussen plus wat Monday nog meer had. */
function optionsFor(type: ImportType, values: string[]): Option[] {
  const names = [...new Set(values.flatMap((v) => (type === "multiSelect" ? v.split(/,\s*/) : [v])).map((v) => v.trim()).filter(Boolean))].slice(0, 200);
  if (type === "status") {
    const base = standardStatusOptions();
    const known = new Set(base.map((o) => o.name.toLowerCase()));
    return [...base, ...names.filter((n) => !known.has(n.toLowerCase())).map((n, i) => statusOption(n.slice(0, 100), i))];
  }
  const palette = COLORS.filter((c) => c !== "gray");
  return names.map((n, i) => ({ id: newId("o"), name: n.slice(0, 100), color: palette[i % palette.length] as Color }));
}

export interface ImportPerson {
  id: string;
  name: string;
  email?: string;
}

/** Een naam uit Monday bij een collega: volledige naam, e-mail, of een voornaam die maar één keer voorkomt. */
export function matchPerson(name: string, people: ImportPerson[]): string | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  const exact = people.find((p) => p.name.trim().toLowerCase() === n || p.email?.toLowerCase() === n);
  if (exact) return exact.id;
  const first = n.split(/\s+/)[0];
  const byFirst = people.filter((p) => p.name.trim().toLowerCase().split(/\s+/)[0] === first);
  return byFirst.length === 1 ? byFirst[0]!.id : null;
}

export interface ImportRow {
  title: string;
  props: Record<string, PropValue>;
  /** Links naar bijlagen, per bestandenkolom; de server haalt ze op. */
  files: Record<string, string[]>;
  subitems: ImportRow[];
}

export interface ImportPlan {
  schema: DbSchema;
  rows: ImportRow[];
  /** Kolom-id van de groep en van Hoofditem (als er subitems zijn). */
  groupProperty: string;
  subitemProperty: string | null;
  /** Namen die we niet bij een collega konden vinden. */
  unknownPeople: string[];
  /** Waarden die niet pasten (bijvoorbeeld een datum die geen datum is), per kolomnaam. */
  skipped: Record<string, number>;
}

/** Een link uit Monday ("Tekst - https://…" of alleen de link). */
function urlOf(s: string): string {
  const m = /(https?:\/\/\S+)$/.exec(s.trim());
  return m ? m[1]! : s.trim();
}

/** Schema en rijen maken uit de export en de gekozen soorten. */
export function buildImport(board: MondayBoard, columns: ColumnPlan[], subColumns: ColumnPlan[], people: ImportPerson[]): ImportPlan {
  const hasSubs = board.items.some((i) => i.subitems.length > 0) && subColumns.length > 0;
  const groupProp: Property = { id: newId("p"), name: "Groep", type: "select", options: optionsFor("select", board.groups) };
  const subProp: Property | null = hasSubs ? { id: newId("p"), name: "Hoofditem", type: "relation", relation: { databaseId: "" }, subitems: true } : null;
  const unknown = new Set<string>();
  const skipped: Record<string, number> = {};

  const makeProps = (plans: ColumnPlan[], rows: MondayRow[], level?: "item" | "subitem") =>
    plans
      .filter((c) => c.type !== "skip")
      .map((c) => {
        const values = rows.map((r) => cellString(r.cells[c.index], c.type)).filter(Boolean);
        const type = c.type as Exclude<ImportType, "skip">;
        const prop: Property = {
          id: newId("p"),
          name: c.name,
          type,
          ...(type === "status" || type === "select" || type === "multiSelect" ? { options: optionsFor(type, values) } : {}),
          ...(level ? { level } : {}),
        };
        return { plan: c, prop };
      });
  const itemCols = makeProps(columns, board.items, hasSubs ? "item" : undefined);
  const subCols = hasSubs ? makeProps(subColumns, board.items.flatMap((i) => i.subitems), "subitem") : [];

  const convert = (cols: { plan: ColumnPlan; prop: Property }[], row: MondayRow): Pick<ImportRow, "props" | "files"> => {
    const props: Record<string, PropValue> = {};
    const files: Record<string, string[]> = {};
    for (const { plan, prop } of cols) {
      const raw = row.cells[plan.index];
      const s = cellString(raw, plan.type);
      if (!s) continue;
      const miss = () => (skipped[prop.name] = (skipped[prop.name] ?? 0) + 1);
      if (prop.type === "date") {
        const d = parseMondayDate(raw);
        if (d) props[prop.id] = d;
        else miss();
      } else if (prop.type === "files") {
        const urls = s.split(/,\s*|\s+(?=https?:)/).map((u) => u.trim()).filter((u) => FILE_URL.test(u));
        if (urls.length) files[prop.id] = urls.slice(0, 50);
      } else if (prop.type === "person") {
        const ids: string[] = [];
        for (const name of s.split(/,\s*/)) {
          const idv = matchPerson(name, people);
          if (idv) ids.push(idv);
          else if (name.trim()) unknown.add(name.trim());
        }
        if (ids.length) props[prop.id] = [...new Set(ids)];
      } else if (prop.type === "url") {
        props[prop.id] = urlOf(s);
      } else {
        const r = parseCellText(prop, s, people);
        if (r.ok && r.value !== null) props[prop.id] = r.value;
        else if (!r.ok) miss();
      }
    }
    return { props, files };
  };

  const rows: ImportRow[] = board.items.map((item) => {
    const own = convert(itemCols, item);
    const group = groupProp.options!.find((o) => o.name === item.group.slice(0, 100));
    return {
      title: item.name.slice(0, 300),
      props: { ...own.props, ...(group ? { [groupProp.id]: group.id } : {}) },
      files: own.files,
      subitems: hasSubs ? item.subitems.map((s) => ({ title: s.name.slice(0, 300), ...convert(subCols, s), subitems: [] })) : [],
    };
  });

  const properties = [groupProp, ...itemCols.map((c) => c.prop), ...(subProp ? [subProp] : []), ...subCols.map((c) => c.prop)];
  const visible = itemCols.map((c) => c.prop.id);
  const due = itemCols.find((c) => c.prop.type === "date" && /deadline|datum|date/i.test(c.prop.name))?.prop.id;
  const schema: DbSchema = {
    properties,
    views: [{ id: newId("v"), name: "Hoofdtabel", type: "table", filters: [], sorts: [], groupBy: groupProp.id, visible }],
    board: { groupProperty: groupProp.id, ...(due ? { dueProperty: due } : {}) },
  };
  return { schema, rows, groupProperty: groupProp.id, subitemProperty: subProp?.id ?? null, unknownPeople: [...unknown].sort(), skipped };
}
