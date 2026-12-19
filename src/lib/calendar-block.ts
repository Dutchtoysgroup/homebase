import { z } from "zod";
import { addDays, dayKey, personColor, isSubitemRow, schemaForLevel, subitemProperty, weekStart, type Color, type DateValue, type DbSchema, type PersonColor, type Property, type Row } from "./db-model";
import { statusDueProperty } from "./notes-model";

/**
 * Kalenderblok over borden (plan 4.8, punt 1). Eén kalender op een pagina met de items van meerdere borden, elk met
 * een eigen datumkolom (en een aparte voor subitems), een keuze van groepen, en een kleur en label per item. Zo bouw je
 * de widgets *Communicatie kalender* en *Werkoverzicht intern* van het dashboard *Planning & opvolging* na.
 *
 * Dit bestand is puur (geen database, geen React): de browser haalt de borden op met jouw rechten en rekent hier.
 */

export const WEEKDAYS = ["ma", "di", "wo", "do", "vr", "za", "zo"];
export const MONTH_NAMES = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

export function weekNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((date.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

/** De dagen die een maand- of weekkalender toont (hele weken, maandag eerst), eventueel zonder weekend. */
export function calendarDays(anchor: string, range: "month" | "week", weekends: boolean): string[] {
  let start: string;
  let count: number;
  if (range === "week") {
    start = weekStart(anchor);
    count = 7;
  } else {
    start = weekStart(anchor.slice(0, 8) + "01");
    const [y, m] = anchor.split("-").map(Number);
    const end = addDays(weekStart(dayKey(new Date(y, m, 0))), 6);
    count = Math.round((Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 1, +end.slice(8)) - Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8))) / 86400000) + 1;
  }
  const all = Array.from({ length: count }, (_, i) => addDays(start, i));
  return weekends ? all : all.filter((_, i) => i % 7 < 5);
}

// ---------------------------------------------------------------------------------------------
// Instellingen
// ---------------------------------------------------------------------------------------------

const id = z.string().min(1).max(64);

export const calendarSourceSchema = z.object({
  databaseId: z.string().uuid(),
  /** De datumkolom van de items; leeg = de deadline van het bord. */
  dateProperty: id.optional(),
  /** De datumkolom van de subitems; leeg = hun deadline; null = geen subitems. */
  subitemDateProperty: id.nullable().optional(),
  /** Welke groepen: alle (zonder archief), de bovenste groep (schuift mee), of een eigen keuze. */
  groups: z.union([z.literal("all"), z.literal("top"), z.array(id).max(100)]).optional(),
});
export type CalendarSource = z.infer<typeof calendarSourceSchema>;

export const COLOR_BY = ["board", "person", "status", "group"] as const;
export type ColorBy = (typeof COLOR_BY)[number];
export const LABEL_BY = ["none", "owner", "parent"] as const;
export type LabelBy = (typeof LABEL_BY)[number];

export const calendarSettingsSchema = z.object({
  sources: z.array(calendarSourceSchema).max(10),
  colorBy: z.enum(COLOR_BY),
  label: z.enum(LABEL_BY),
  range: z.enum(["month", "week"]),
  weekends: z.boolean(),
  times: z.boolean().optional(),
  hideNames: z.boolean().optional(),
  lowest: z.boolean().optional(),
});
export type CalendarSettings = z.infer<typeof calendarSettingsSchema>;

/** De bronnen uit het blok (als tekst opgeslagen); kapotte of onbekende invoer wordt een lege lijst. */
export function parseSources(text: string): CalendarSource[] {
  try {
    const parsed = z.array(z.unknown()).max(10).parse(JSON.parse(text || "[]"));
    return parsed.flatMap((s) => {
      const r = calendarSourceSchema.safeParse(s);
      return r.success ? [r.data] : [];
    });
  } catch {
    return [];
  }
}

/** Een datumkolom (of een samentelling die een datum oplevert, zoals *Volgende deadline*) van een item of subitem. */
export function dateColumns(schema: DbSchema, subitem: boolean): Property[] {
  return schemaForLevel(schema, subitem).properties.filter((p) => p.type === "date" || (p.type === "rollup" && (p.rollup?.fn === "min" || p.rollup?.fn === "max")));
}

/** De standaard datumkolom: de deadline van het bord als die bij dit niveau hoort, anders de eerste passende. */
export function defaultDateColumn(schema: DbSchema, subitem: boolean): Property | null {
  const level = schemaForLevel(schema, subitem);
  return statusDueProperty(level) ?? dateColumns(schema, subitem)[0] ?? null;
}

export function hasSubitems(schema: DbSchema, databaseId: string): boolean {
  return !!subitemProperty(schema, databaseId);
}

/** De groepen van een bord (keuzes van de groepkolom), met of ze een archiefgroep zijn. */
export function boardGroups(schema: DbSchema): { id: string; name: string; color: Color; archive: boolean }[] {
  const gp = schema.properties.find((p) => p.id === schema.board?.groupProperty);
  return (gp?.options ?? []).map((o) => ({ id: o.id, name: o.name, color: o.color, archive: !!o.archive }));
}

/** Welke groepen meedoen; null = het bord heeft geen groepen (dan telt alles). */
export function allowedGroups(schema: DbSchema, groups: CalendarSource["groups"]): Set<string> | null {
  const all = boardGroups(schema);
  if (!all.length) return null;
  if (Array.isArray(groups)) return new Set(groups);
  const open = all.filter((g) => !g.archive);
  if (groups === "top") return new Set(open.slice(0, 1).map((g) => g.id));
  return new Set(open.map((g) => g.id));
}

// ---------------------------------------------------------------------------------------------
// Items in de kalender
// ---------------------------------------------------------------------------------------------

export interface CalendarBoard {
  source: CalendarSource;
  id: string;
  title: string;
  schema: DbSchema;
  /** De rijen na het rekenen (samentellingen en formules ingevuld). */
  rows: Row[];
  people: Record<string, string>;
  canEdit: boolean;
}

export interface CalendarEvent {
  key: string;
  rowId: string;
  databaseId: string;
  title: string;
  /** Eerste en laatste dag (JJJJ-MM-DD). */
  start: string;
  end: string;
  /** Tijd bij een begin met tijd ("09:30"). */
  time?: string;
  /** Eindtijd op dezelfde dag ("11:00"), voor "09:30–11:00". */
  endTime?: string;
  color: PersonColor;
  /** Extra tekst achter de naam: eigenaar of hoofditem. */
  label?: string;
  subitem: boolean;
  /** Het veld om te verzetten (null bij een samentelling: die kun je niet slepen). */
  moveProperty: string | null;
  value: DateValue;
}

export interface LegendEntry {
  key: string;
  label: string;
  color: PersonColor;
}

export { colorFor, personColor, personColors } from "./db-model";

const BOARD_COLORS: Color[] = ["blue", "green", "orange", "purple", "pink", "red", "yellow", "brown"];

function asDate(v: unknown): DateValue | null {
  return v && typeof v === "object" && typeof (v as DateValue).start === "string" ? (v as DateValue) : null;
}

/**
 * Alle items van de borden als kalenderitems, met kleur en label. De persoonskleur hoort bij de eigenaar van de rij zelf.
 * Voor groep en status blijft het hoofditem leidend. Een item zonder datum staat er niet in.
 */
export function calendarEvents(boards: CalendarBoard[], opts: { colorBy: ColorBy; label: LabelBy; lowest?: boolean }): { events: CalendarEvent[]; legend: LegendEntry[]; undated: number } {
  const events: CalendarEvent[] = [];
  const legend = new Map<string, LegendEntry>();
  let undated = 0;
  // Iedereen die op deze borden kan staan: zo krijgt ieder een eigen kleur, dezelfde als op het bord (#54).
  const everyone = [...new Set(boards.flatMap((b) => Object.keys(b.people)))];
  boards.forEach((b, bi) => {
    const groupProp = b.schema.board?.groupProperty;
    const allowed = allowedGroups(b.schema, b.source.groups);
    const subProp = subitemProperty(b.schema, b.id);
    const byId = new Map(b.rows.map((r) => [r.id, r]));
    const itemDate = b.source.dateProperty ?? defaultDateColumn(b.schema, false)?.id ?? null;
    const subDate = b.source.subitemDateProperty === null ? null : (b.source.subitemDateProperty ?? defaultDateColumn(b.schema, true)?.id ?? null);
    const itemCols = schemaForLevel(b.schema, false).properties;
    const subCols = schemaForLevel(b.schema, true).properties;
    const person = (cols: Property[]) => cols.find((p) => p.type === "person");
    const status = (cols: Property[]) => cols.find((p) => p.type === "status" && p.id !== groupProp);
    const boardColor = BOARD_COLORS[bi % BOARD_COLORS.length]!;
    if (opts.colorBy === "board") legend.set(`b:${b.id}`, { key: `b:${b.id}`, label: b.title, color: boardColor });

    /** Kleur van een (hoofd)item. */
    const colorOf = (row: Row, cols: Property[]): PersonColor => {
      if (opts.colorBy === "board") return boardColor;
      if (opts.colorBy === "group") {
        const g = boardGroups(b.schema).find((x) => x.id === row.props[groupProp ?? ""]);
        if (g) legend.set(`g:${b.id}:${g.id}`, { key: `g:${b.id}:${g.id}`, label: g.name, color: g.color });
        return g?.color ?? "gray";
      }
      if (opts.colorBy === "status") {
        const s = status(cols);
        const o = s?.options?.find((x) => x.id === row.props[s.id]);
        if (o) legend.set(`s:${o.name.toLowerCase()}`, { key: `s:${o.name.toLowerCase()}`, label: o.name, color: o.color });
        return o?.color ?? "gray";
      }
      const p = person(cols);
      const ids = p ? ((row.props[p.id] as string[] | null) ?? []) : [];
      if (!ids.length) return "gray";
      const key = ids.slice().sort().join("+");
      const color = personColor(key, everyone);
      legend.set(`p:${key}`, { key: `p:${key}`, label: ids.map((i) => b.people[i] ?? "Onbekend").join(" + "), color });
      return color;
    };

    // "Alleen de laagste subitems" (zoals in Monday): een item met subitems toont alleen zijn subitems.
    const hasChildren = new Set<string>();
    if (opts.lowest && subProp && subDate) {
      for (const r of b.rows) {
        const p = (r.props[subProp.id] as string[] | null)?.[0];
        if (p && p !== r.id && byId.has(p)) hasChildren.add(p);
      }
    }

    for (const row of b.rows) {
      if (hasChildren.has(row.id)) continue;
      const sub = isSubitemRow(b.schema, row.props);
      const parentId = sub && subProp ? ((row.props[subProp.id] as string[])[0] ?? null) : null;
      const parent = parentId ? byId.get(parentId) : undefined;
      if (sub && (!parent || !subDate)) continue;
      const groupRow = parent ?? row;
      if (allowed && !allowed.has(groupRow.props[groupProp ?? ""] as string)) continue;
      const propId = sub ? subDate : itemDate;
      const value = propId ? asDate(row.props[propId]) : null;
      if (!value) {
        undated++;
        continue;
      }
      const cols = sub ? subCols : itemCols;
      const prop = b.schema.properties.find((p) => p.id === propId);
      const owner = person(cols);
      const ownerNames = owner ? ((row.props[owner.id] as string[] | null) ?? []).map((i) => b.people[i] ?? "Onbekend").join(", ") : "";
      const label = opts.label === "owner" ? ownerNames || undefined : opts.label === "parent" ? (parent?.title || undefined) : undefined;
      const start = value.start.slice(0, 10);
      const end = (value.end ?? value.start).slice(0, 10);
      events.push({
        key: `${b.id}:${row.id}`,
        rowId: row.id,
        databaseId: b.id,
        title: row.title || "Naamloos",
        start,
        end: end < start ? start : end,
        ...(value.start.length > 10 ? { time: value.start.slice(11, 16) } : {}),
        ...(value.start.length > 10 && value.end && value.end.length > 10 && value.end.slice(0, 10) === start ? { endTime: value.end.slice(11, 16) } : {}),
        color: opts.colorBy === "person" ? colorOf(row, cols) : colorOf(groupRow, itemCols),
        ...(label ? { label } : {}),
        subitem: sub,
        moveProperty: b.canEdit && prop?.type === "date" ? prop.id : null,
        value,
      });
    }
  });
  events.sort((a, b) => a.start.localeCompare(b.start) || (a.time ?? "").localeCompare(b.time ?? "") || a.title.localeCompare(b.title, "nl"));
  return { events, legend: [...legend.values()], undated };
}

/** De items op een dag. */
export function eventsOn(events: CalendarEvent[], day: string): CalendarEvent[] {
  return events.filter((e) => e.start <= day && day <= e.end);
}
