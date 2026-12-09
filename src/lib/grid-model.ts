import { valueText } from "./automation-model";
import type { DateValue, Option, Property, PropValue } from "./db-model";

/**
 * Het bord als spreadsheet (R20): tekst uit Excel omzetten naar waarden, en waarden naar tekst om te kopiëren.
 * Pure functies (ook in de browser), zodat ze te testen zijn. Het toetsenbord en de selectie staan in
 * src/components/board/grid.ts.
 */

/** Velden die je niet met de hand vult (berekend of automatisch): plakken en leegmaken slaan ze over. */
const READ_ONLY = new Set<Property["type"]>(["formula", "rollup", "id", "createdTime", "lastEditedTime", "createdBy", "lastEditedBy", "completedTime", "files", "relation", "timeTracking"]);
export const isPastable = (p: Property) => !READ_ONLY.has(p.type);

/** Tekst van het klembord (tabs en regels, zoals Excel en Google Sheets kopiëren) naar een raster. */
export function parseTsv(text: string): string[][] {
  const clean = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  if (!clean) return [];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

/** Een raster naar tekst voor het klembord (Excel plakt dit in de juiste cellen). */
export function toTsv(grid: string[][]): string {
  const q = (s: string) => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return grid.map((r) => r.map(q).join("\t")).join("\n");
}

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mrt: 3, maa: 3, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12,
};

/** "3-12-2026", "03/12/2026", "2026-12-03", "3 dec 2026" (met eventueel "14:30") naar een datum. Dag eerst, zoals in Nederland. */
export function parseDateText(text: string): DateValue | null {
  const s = text.trim().toLowerCase();
  const time = /(?:\s|t)(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(s);
  const datePart = time ? s.slice(0, time.index).trim() : s;
  let y: number, m: number, d: number;
  let r: RegExpExecArray | null;
  if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(datePart))) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(datePart))) {
    [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (y < 100) y += 2000;
  } else if ((r = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(datePart)) && MONTHS[r[2]]) [d, m, y] = [Number(r[1]), MONTHS[r[2]], Number(r[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  const day = `${y}-${pad(m)}-${pad(d)}`;
  if (time) {
    const hh = Number(time[1]);
    const mm = Number(time[2]);
    if (hh > 23 || mm > 59) return null;
    return { start: `${day}T${pad(hh)}:${pad(mm)}` };
  }
  return { start: day };
}

/** "1.234,50", "1234.5", "€ 12,50", "15%" naar een getal. */
export function parseNumberText(text: string): number | null {
  let s = text.trim().replace(/[€$%\s]/g, "");
  if (!s) return null;
  if (/,\d{1,}$/.test(s) && s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); // Nederlands: 1.234,5
  else s = s.replace(/,/g, ""); // Engels: 1,234.5
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const TRUE = new Set(["ja", "j", "x", "true", "waar", "1", "yes", "y", "✓", "✔", "v"]);
const FALSE = new Set(["nee", "n", "false", "onwaar", "0", "no", ""]);

export type CellParse =
  /** Een waarde om op te slaan. */
  | { ok: true; value: PropValue; newOptions?: string[] }
  /** Niet te begrijpen (een onbekende status, persoon of datum): overslaan. */
  | { ok: false; reason: string };

/**
 * Tekst uit één cel naar een waarde voor dit veld. Onbekende keuzes worden nieuwe keuzes (behalve bij een status:
 * die zijn vast), onbekende personen en rare datums worden overgeslagen.
 */
export function parseCellText(property: Property, text: string, people: { id: string; name: string; email?: string }[]): CellParse {
  const s = text.trim();
  if (!isPastable(property)) return { ok: false, reason: "berekende kolom" };
  if (!s) return { ok: true, value: property.type === "checkbox" ? false : null };
  const byName = (name: string): Option | undefined => property.options?.find((o) => o.name.trim().toLowerCase() === name.trim().toLowerCase());
  switch (property.type) {
    case "number": {
      const n = parseNumberText(s);
      return n === null ? { ok: false, reason: "geen getal" } : { ok: true, value: n };
    }
    case "checkbox": {
      const k = s.toLowerCase();
      if (TRUE.has(k)) return { ok: true, value: true };
      if (FALSE.has(k)) return { ok: true, value: false };
      return { ok: false, reason: "geen ja of nee" };
    }
    case "date": {
      const d = parseDateText(s);
      return d ? { ok: true, value: d } : { ok: false, reason: "geen datum" };
    }
    case "status": {
      const o = byName(s);
      return o ? { ok: true, value: o.id } : { ok: false, reason: "onbekende status" };
    }
    case "select": {
      const o = byName(s);
      return o ? { ok: true, value: o.id } : { ok: true, value: null, newOptions: [s.slice(0, 100)] };
    }
    case "multiSelect": {
      const names = s.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
      const ids: string[] = [];
      const fresh: string[] = [];
      for (const n of names) {
        const o = byName(n);
        if (o) ids.push(o.id);
        else fresh.push(n.slice(0, 100));
      }
      return { ok: true, value: ids, ...(fresh.length ? { newOptions: fresh } : {}) };
    }
    case "person": {
      const names = s.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
      const ids = names.map((n) => people.find((p) => p.name.toLowerCase() === n || p.email?.toLowerCase() === n || p.name.toLowerCase().split(/\s+/)[0] === n)?.id);
      if (ids.some((x) => !x)) return { ok: false, reason: "onbekende persoon" };
      return { ok: true, value: [...new Set(ids as string[])] };
    }
    default:
      return { ok: true, value: s };
  }
}

/** Een waarde als tekst om te kopiëren. Datums als 3-12-2026 (dat leest Excel in Nederland als datum). */
export function copyText(property: Property, value: PropValue | undefined, people: Record<string, string>): string {
  if (value === null || value === undefined) return "";
  if (property.type === "date") {
    const v = value as DateValue;
    if (!v?.start) return "";
    const [y, m, d] = v.start.slice(0, 10).split("-").map(Number);
    return `${d}-${m}-${y}${v.start.length === 16 ? ` ${v.start.slice(11)}` : ""}`;
  }
  if (property.type === "number" && typeof value === "number") return String(value).replace(".", ",");
  return valueText(property, value, people);
}

/** Een rechthoek in het raster: rijen en kolommen, van-tot (inclusief). Kolom 0 is de naam van het item. */
export interface GridRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export const normRange = (a: { r: number; c: number }, b: { r: number; c: number }): GridRange => ({
  r1: Math.min(a.r, b.r),
  c1: Math.min(a.c, b.c),
  r2: Math.max(a.r, b.r),
  c2: Math.max(a.c, b.c),
});

export const inRange = (g: GridRange | null, r: number, c: number) => Boolean(g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
