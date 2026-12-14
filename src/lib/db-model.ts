/**
 * Databases (R30–R34): velden, weergaven, filteren, sorteren en groeperen.
 * Pure functies zonder database of React, zodat ze in de browser én op de server werken en los te testen zijn.
 *
 * Een database is een pagina (kind "database") met een schema: een lijst velden en een lijst weergaven.
 * Elke rij is een pagina (kind "row") onder de database, met waarden per veld-id in `props`.
 * De titel van een rij is de paginatitel; die is geen apart veld.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------------------------
// Velden
// ---------------------------------------------------------------------------------------------

export const COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type Color = (typeof COLORS)[number];
export const COLOR_LABELS: Record<Color, string> = {
  gray: "Grijs",
  brown: "Bruin",
  orange: "Oranje",
  yellow: "Geel",
  green: "Groen",
  blue: "Blauw",
  purple: "Paars",
  pink: "Roze",
  red: "Rood",
};

/**
 * Statusgroepen, zoals in Notion: wat telt als "klaar" bepaalt Notities & taken. "Gesloten" (bijvoorbeeld
 * Geannuleerd) is niet open en niet klaar: het staat niet meer in Mijn werk en telt niet mee als afgerond (R22).
 */
export const STATUS_GROUPS = ["todo", "doing", "done", "closed"] as const;
export type StatusGroup = (typeof STATUS_GROUPS)[number];
export const STATUS_GROUP_LABELS: Record<StatusGroup, string> = { todo: "Te doen", doing: "Bezig", done: "Klaar", closed: "Gesloten" };

/** Is dit werk af (klaar of gesloten)? Dan hoort het niet meer bij open werk, herinneringen of deadlinemails. */
export const isFinishedGroup = (group: StatusGroup | null | undefined) => group === "done" || group === "closed";

/**
 * De standaardstatussen voor borden (R59): één set voor alle teams, gekoppeld aan de statusgroepen. Een bord mag er
 * labels bij zetten. Elke aanroep geeft nieuwe id's.
 */
export function standardStatusOptions(): Option[] {
  const o = (name: string, color: Color, group: StatusGroup): Option => ({ id: newId("o"), name, color, group });
  return [
    o("Nog niet gestart", "gray", "todo"),
    o("In de maak", "orange", "doing"),
    o("Feedback nodig", "purple", "doing"),
    o("Herzien", "yellow", "doing"),
    o("Vastgelopen", "red", "doing"),
    o("Klaar voor lancering", "blue", "doing"),
    o("Doorlopend", "brown", "doing"),
    o("Live", "pink", "done"),
    o("Volledig afgerond", "green", "done"),
    o("Geannuleerd", "gray", "closed"),
  ];
}

export const PROPERTY_TYPES = [
  "text", "number", "select", "multiSelect", "status", "date", "person", "checkbox", "url", "phone", "email", "place", "files",
  "relation", "timeTracking", "rollup", "formula", "id", "createdTime", "lastEditedTime", "createdBy", "lastEditedBy", "completedTime",
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];
export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  text: "Tekst",
  number: "Getal",
  select: "Keuze",
  multiSelect: "Meerkeuze",
  status: "Status",
  date: "Datum",
  person: "Persoon",
  checkbox: "Vinkje",
  url: "Link",
  phone: "Telefoon",
  email: "E-mail",
  place: "Plaats",
  files: "Bestanden",
  timeTracking: "Tijdregistratie",
  relation: "Relatie",
  rollup: "Samentelling",
  formula: "Formule",
  id: "ID",
  createdTime: "Gemaakt om",
  lastEditedTime: "Laatst bewerkt om",
  createdBy: "Gemaakt door",
  lastEditedBy: "Laatst bewerkt door",
  completedTime: "Afgerond op",
};

/** Velden die Homebase zelf uitrekent; je typt er niets in. */
export const COMPUTED_TYPES: ReadonlySet<PropertyType> = new Set(["rollup", "formula", "id", "createdTime", "lastEditedTime", "createdBy", "lastEditedBy", "timeTracking", "completedTime"]);
export const isComputed = (type: PropertyType) => COMPUTED_TYPES.has(type);

/** Groepen in het menu "Type kiezen", zoals in Notion. */
export const PROPERTY_TYPE_GROUPS: { label: string; types: PropertyType[] }[] = [
  { label: "Basis", types: ["text", "number", "select", "multiSelect", "status", "date", "person", "checkbox", "url", "phone", "email", "place", "files"] },
  { label: "Gekoppeld en berekend", types: ["relation", "rollup", "formula", "id", "timeTracking"] },
  { label: "Automatisch", types: ["createdTime", "lastEditedTime", "createdBy", "lastEditedBy", "completedTime"] },
];

export const ROLLUP_FNS = ["count", "countNotEmpty", "sum", "average", "min", "max", "list", "percentChecked"] as const;
export type RollupFn = (typeof ROLLUP_FNS)[number];
export const ROLLUP_FN_LABELS: Record<RollupFn, string> = {
  count: "Aantal gekoppeld",
  countNotEmpty: "Aantal ingevuld",
  sum: "Som",
  average: "Gemiddelde",
  min: "Kleinste of vroegste",
  max: "Grootste of laatste",
  list: "Alle waarden tonen",
  percentChecked: "Percentage aangevinkt",
};

export const NUMBER_FORMATS = ["plain", "euro", "percent"] as const;
export type NumberFormat = (typeof NUMBER_FORMATS)[number];
/** Samenvatting onder een getalkolom op een bord (2.3), zoals in Monday. Standaard de som. */
export const NUMBER_SUMMARIES = ["sum", "avg", "median", "min", "max", "count", "none"] as const;
export type NumberSummary = (typeof NUMBER_SUMMARIES)[number];
export const NUMBER_SUMMARY_LABELS: Record<NumberSummary, string> = { sum: "Som", avg: "Gemiddelde", median: "Mediaan", min: "Laagste", max: "Hoogste", count: "Aantal ingevuld", none: "Geen" };

/** Een getal tonen zoals het veld het wil: euro, procent, of met een eigen eenheid ("12 stuks"). */
export function formatNumberValue(property: Pick<Property, "numberFormat" | "numberUnit">, n: number): string {
  if (property.numberFormat === "euro") return n.toLocaleString("nl-NL", { style: "currency", currency: "EUR" });
  if (property.numberFormat === "percent") return `${n.toLocaleString("nl-NL")}%`;
  const unit = property.numberUnit?.trim();
  return unit ? `${n.toLocaleString("nl-NL")} ${unit}` : n.toLocaleString("nl-NL");
}

/**
 * Looptijd als balk (2.3, zoals de Timeline-kolom in Monday): hoeveel van de looptijd al verstreken is, 0 tot 100.
 * Begin- en einddag tellen allebei mee: op de laatste dag is het 100.
 */
export function timelineProgress(start: string, end: string, today: string): { pct: number; days: number } {
  const day = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / 86_400_000;
  const a = day(start);
  const b = Math.max(day(end), a);
  const t = day(today);
  const days = b - a + 1;
  const pct = t < a ? 0 : t >= b ? 100 : Math.round(((t - a + 1) / days) * 100);
  return { pct, days };
}

/** De samenvatting van een rij getallen (lege cellen tellen niet mee). Geeft null als er niets te tonen is. */
export function summarizeNumbers(values: unknown[], fn: NumberSummary = "sum"): number | null {
  const nums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (fn === "none") return null;
  if (fn === "count") return nums.length;
  if (!nums.length) return fn === "sum" ? 0 : null;
  const round = (n: number) => Math.round(n * 100) / 100;
  switch (fn) {
    case "sum":
      return round(nums.reduce((a, b) => a + b, 0));
    case "avg":
      return round(nums.reduce((a, b) => a + b, 0) / nums.length);
    case "median": {
      const s = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(s.length / 2);
      return round(s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2);
    }
    case "min":
      return Math.min(...nums);
    case "max":
      return Math.max(...nums);
  }
}

const id = z.string().min(1).max(40);
const optionSchema = z.object({
  id,
  name: z.string().max(100),
  color: z.enum(COLORS),
  group: z.enum(STATUS_GROUPS).optional(),
  /** Notities en taken (scherm Notities): is deze lijst voor notities of taken, in welke map, en welke weergave. */
  kind: z.enum(["note", "task"]).optional(),
  folder: id.optional(),
  view: z.enum(["list", "board", "calendar"]).optional(),
  /**
   * Bord: archiefgroep (R5). Standaard dicht, en de items worden pas geladen als je hem openklapt, zodat een groot
   * archief een bord niet traag maakt.
   */
  archive: z.boolean().optional(),
});
export type Option = z.infer<typeof optionSchema>;

const propertySchema = z.object({
  id,
  name: z.string().max(100),
  type: z.enum(PROPERTY_TYPES),
  options: z.array(optionSchema).max(200).optional(),
  /** Mappen voor de opties (lijsten op het scherm Notities), in volgorde. */
  folders: z.array(z.object({ id, name: z.string().max(60) })).max(30).optional(),
  /** Relatie: met welke database. */
  relation: z.object({ databaseId: z.uuid() }).optional(),
  /**
   * Subitems (zoals in Monday en de sub-items van Notion): deze relatie naar de eigen database wijst naar het
   * hoofditem. Een bord toont zulke rijen onder hun hoofditem in plaats van los in een groep.
   */
  subitems: z.boolean().optional(),
  /**
   * Op een bord met subitems: hoort deze kolom bij de items, bij de subitems, of (leeg) bij allebei. Zo heeft een
   * subitem eigen kolommen, zoals in Monday, terwijl alles in één database blijft (rechten, zoeken, automatiseringen).
   */
  level: z.enum(["item", "subitem"]).optional(),
  /** Afhankelijkheden (tijdlijn): deze relatie naar de eigen database betekent "wacht op". */
  dependsOn: z.boolean().optional(),
  /** Samentelling: via welke relatie, welk veld daar (of "title"), en hoe. */
  /** `onlyOpen`: alleen gekoppelde rijen die nog niet klaar of gestopt zijn (R7). */
  rollup: z.object({ relation: id, target: id, fn: z.enum(ROLLUP_FNS), onlyOpen: z.boolean().optional() }).optional(),
  /** Formule, zie src/lib/formula.ts. */
  formula: z.object({ expression: z.string().max(2000) }).optional(),
  /** ID: voorvoegsel, bijvoorbeeld "TAAK" geeft TAAK-12. */
  idPrefix: z.string().max(10).optional(),
  /** Getal: hoe tonen. */
  numberFormat: z.enum(NUMBER_FORMATS).optional(),
  /** Getal: eigen eenheid achter het getal (bij gewone getallen), bijvoorbeeld "stuks" of "uur". */
  numberUnit: z.string().trim().max(12).optional(),
  /** Getal: wat er op een bord onder de groep staat (som, gemiddelde, …). */
  numberSummary: z.enum(NUMBER_SUMMARIES).optional(),
  /** Keuze of status: de keuze (id) die een nieuwe rij krijgt als er niets is ingevuld, zoals de standaard in Notion. */
  defaultOption: id.optional(),
});
export type Property = z.infer<typeof propertySchema>;

// ---------------------------------------------------------------------------------------------
// Weergaven
// ---------------------------------------------------------------------------------------------

export const VIEW_TYPES = ["table", "board", "calendar", "timeline", "list", "gallery", "form", "ticktick"] as const;
export type ViewType = (typeof VIEW_TYPES)[number];
export const VIEW_TYPE_LABELS: Record<ViewType, string> = { table: "Tabel", board: "Bord", calendar: "Kalender", timeline: "Tijdlijn", list: "Lijst", gallery: "Galerij", form: "Formulier", ticktick: "TickTick" };

/** Formulier: welke velden je kunt invullen. Berekende velden, relaties en ID's niet. */
export const FORM_TYPES: ReadonlySet<PropertyType> = new Set(["text", "number", "select", "multiSelect", "status", "date", "person", "checkbox", "url", "phone", "email", "place"]);
export const FORM_AUDIENCES = ["members", "everyone"] as const;
export type FormAudience = (typeof FORM_AUDIENCES)[number];
export const FORM_AUDIENCE_LABELS: Record<FormAudience, string> = {
  members: "Iedereen die dit bord kan openen",
  everyone: "Iedereen in Homebase",
};

/** Tijdlijn: hoe ver ingezoomd (breedte van een dag in pixels). */
export const TIMELINE_SCALES = ["day", "week", "month"] as const;
export type TimelineScale = (typeof TIMELINE_SCALES)[number];
export const TIMELINE_SCALE_LABELS: Record<TimelineScale, string> = { day: "Dagen", week: "Weken", month: "Maanden" };
export const TIMELINE_DAY_PX: Record<TimelineScale, number> = { day: 44, week: 18, month: 5 };

export const FILTER_OPS = [
  "contains",
  "notContains",
  "is",
  "isNot",
  "isEmpty",
  "isNotEmpty",
  "eq",
  "gt",
  "lt",
  "checked",
  "unchecked",
  "today",
  "overdue",
  "next7",
  "thisWeek",
  "onOrBeforeToday",
  "isMe",
  "notDone",
  "done",
  /** Keuze, status of meerkeuze: de waarde is een van deze keuzes (value = lijst met keuze-id's). */
  "isAnyOf",
  "isNoneOf",
  /** Status: de keuze valt in deze statusgroep (value = "todo", "doing", "done" of "closed"). */
  "inGroup",
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

const filterSchema = z.object({
  /** Veld-id, of "title". */
  property: id,
  op: z.enum(FILTER_OPS),
  value: z.unknown().optional(),
});
export type Filter = z.infer<typeof filterSchema>;

const sortSchema = z.object({ property: id, dir: z.enum(["asc", "desc"]) });
export type Sort = z.infer<typeof sortSchema>;

const formSchema = z.object({
  title: z.string().max(200).default(""),
  description: z.string().max(2000).default(""),
  /** Vragen, in volgorde. `property` is een veld-id, of "title" voor de naam van de nieuwe rij. */
  questions: z
    .array(
      z.object({
        property: id,
        label: z.string().max(200).optional(),
        help: z.string().max(500).optional(),
        required: z.boolean().default(false),
        /** Keuze, meerkeuze of status: alleen deze keuze-id's staan in het formulier. Leeg of afwezig = alle keuzes. */
        options: z.array(id).max(100).optional(),
      }),
    )
    .max(40)
    .default([]),
  /** Wie hem mag invullen. "everyone" kan alleen iemand met volledige toegang aanzetten. */
  audience: z.enum(FORM_AUDIENCES).default("members"),
  /** Dicht: niemand kan hem nog invullen. */
  closed: z.boolean().optional(),
  /** Tekst na het versturen. */
  thanks: z.string().max(500).optional(),
  /** Op een bord: de groep (keuze-id van het groepveld) waarin een inzending binnenkomt. Zonder: de standaard. */
  group: id.optional(),
});
export type FormConfig = z.infer<typeof formSchema>;

/** Een vraag zoals de invuller hem ziet. */
export interface FormQuestion {
  property: string;
  type: PropertyType | "title";
  label: string;
  help: string | null;
  required: boolean;
  options?: Option[];
}

/** De keuzes die een vraag toont: alle keuzes van het veld, of alleen de gekozen (in de volgorde van het veld). */
export function formQuestionOptions(p: Property, allowed: string[] | undefined): Option[] | undefined {
  if (!p.options) return undefined;
  if (!allowed?.length) return p.options;
  const keep = new Set(allowed);
  return p.options.filter((o) => keep.has(o.id));
}

/** De vragen van een formulier, met de velden en keuzes uit het schema. Vragen naar weggehaalde velden vallen weg. */
export function formQuestions(schema: DbSchema, form: FormConfig): FormQuestion[] {
  return form.questions.flatMap((q): FormQuestion[] => {
    if (q.property === "title") return [{ property: "title", type: "title", label: q.label || "Naam", help: q.help ?? null, required: q.required }];
    const p = schema.properties.find((x) => x.id === q.property);
    if (!p || !FORM_TYPES.has(p.type)) return [];
    const options = formQuestionOptions(p, q.options);
    return [{ property: p.id, type: p.type, label: q.label || p.name, help: q.help ?? null, required: q.required, ...(options ? { options } : {}) }];
  });
}

const viewSchema = z.object({
  id,
  name: z.string().max(60),
  type: z.enum(VIEW_TYPES),
  filters: z.array(filterSchema).max(10).default([]),
  sorts: z.array(sortSchema).max(5).default([]),
  /** Tabel: optioneel groeperen. Bord: verplicht (keuze, status, persoon of vinkje). */
  groupBy: id.nullable().optional(),
  /** Kalender en tijdlijn: welk datumveld (bij de tijdlijn met begin en eind). */
  dateProperty: id.nullable().optional(),
  /** Tijdlijn: zoomniveau. */
  timelineScale: z.enum(TIMELINE_SCALES).optional(),
  /** Formulier (zoals Notion Forms en Monday WorkForms): vragen die als nieuwe rij binnenkomen. */
  form: formSchema.optional(),
  calendarRange: z.enum(["week", "month"]).optional(),
  showWeekends: z.boolean().optional(),
  /** Zichtbare velden, in volgorde. Leeg/afwezig = alle velden. */
  visible: z.array(id).max(50).optional(),
  /**
   * Hoofdtabel van een bord: verborgen kolommen (werkbalk, *Verbergen*). Los van `visible`, zodat een kolom die later
   * bijkomt gewoon zichtbaar is.
   */
  hidden: z.array(id).max(100).optional(),
  /** Voorwaardelijke kleur: de eerste regel die klopt, kleurt de rij of kaart. */
  colorRules: z.array(filterSchema.extend({ color: z.enum(COLORS) })).max(10).optional(),
  /**
   * *Mijn weergave* (2.1): iedereen ziet hier alleen de items waar hij of zij in een persoonskolom staat, ook als
   * dat via een subitem is. Eén gedeelde weergave, met voor ieder een eigen inhoud.
   */
  mine: z.boolean().optional(),
});
export type View = z.infer<typeof viewSchema>;

export const dbSchemaSchema = z.object({
  properties: z.array(propertySchema).max(50),
  views: z.array(viewSchema).min(1).max(20),
  /** Vergrendeld: alleen wie volledige toegang heeft, mag velden en weergaven aanpassen; rijen blijven bewerkbaar. */
  locked: z.boolean().optional(),
  /**
   * Verwijderde weergaven (hooguit 20, 30 dagen), om terug te zetten. Houdt de server zelf bij in saveSchema: wat
   * een gebruiker hier meestuurt, telt niet.
   */
  viewTrash: z.array(viewSchema.extend({ deletedAt: z.string().max(40), deletedBy: z.string().max(40).optional() })).max(20).optional(),
  /**
   * Sjablonen voor nieuwe rijen (zoals in Notion): naam, waarden en de inhoud van de rijpagina (BlockNote-blokken).
   * In de titel wordt {datum} vervangen door de datum van vandaag.
   */
  templates: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(100),
        title: z.string().max(300).default(""),
        props: z.record(z.string(), z.unknown()).default({}),
        blocks: z.array(z.unknown()).max(1000).optional(),
        /** Standaardsjabloon: een nieuwe rij die je in de app maakt, begint hiermee. Hooguit één sjabloon. */
        default: z.boolean().optional(),
      }),
    )
    .max(20)
    .optional(),
  /** Bord in de stijl van Monday (zie src/lib/board-model.ts): de groepen zijn de keuzes van dit keuzeveld. */
  board: z
    .object({
      groupProperty: id,
      /** De datumkolom die als deadline telt (Mijn werk, herinneringen, verzetten). Zonder: zie statusDueProperty. */
      dueProperty: id.optional(),
      /** Kolombreedtes in pixels (R20), per veld-id; "title" is de kolom met de naam van het item. */
      widths: z.record(z.string().max(40), z.number().int().min(60).max(800)).optional(),
      /** Hoe een item op dit bord heet (2.1), bijvoorbeeld "campagne". Zonder: "item". */
      itemName: z.string().trim().min(1).max(30).optional(),
    })
    .optional(),
  /**
   * Planning (fase 2b, zie src/lib/schedule-model.ts): rekenen in werkdagen (weekend en sluitingsdagen tellen niet),
   * een getalkolom met de wachttijd na wat een item op wacht, en een vinkjeskolom voor mijlpalen.
   */
  schedule: z
    .object({
      workdays: z.boolean().optional(),
      lagProperty: id.optional(),
      milestoneProperty: id.optional(),
    })
    .optional(),
});
export type DbSchema = z.infer<typeof dbSchemaSchema>;

// ---------------------------------------------------------------------------------------------
// Waarden
// ---------------------------------------------------------------------------------------------

export interface DateValue {
  /** "2026-12-03" of "2026-12-03T10:00" (lokale tijd). */
  start: string;
  end?: string | null;
}

export type PropValue = string | number | boolean | string[] | DateValue | null;
export type Props = Record<string, PropValue>;

export interface Row {
  id: string;
  title: string;
  props: Props;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  /** Volgorde in de database (voor het samenvoegen van wijzigingen in de browser). */
  position?: number;
}

/** Rijen in de volgorde van de database: positie, dan aanmaakmoment. */
export function sortRows<T extends Row>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

const FILE_REF = /^[0-9a-f-]{36}\/[^/\n]{1,255}$/i;
/** Een link in een bestandenveld (R43): werkbestanden staan in Box (of SharePoint), op het item staat de link. */
const FILE_LINK = /^https:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/i;
export const isFileLink = (v: string) => v.length <= 2000 && FILE_LINK.test(v);
/** Mag dit in een bestandenveld: een geüpload bestand ("bestand-id/naam") of een https-link. */
export const isFileValue = (v: unknown): v is string => typeof v === "string" && (FILE_REF.test(v) || isFileLink(v));

/** "bestand-id/naam" uit elkaar halen. */
export function parseFileRef(ref: string): { id: string; name: string } {
  const i = ref.indexOf("/");
  return { id: ref.slice(0, i), name: ref.slice(i + 1) };
}

/** Een waarde uit een bestandenveld om te tonen: waar hij heen gaat, hoe hij heet, en of het een upload of een link is. */
export function describeFileValue(ref: string): { href: string; name: string; kind: "upload" | "box" | "sharepoint" | "link" } {
  if (!isFileLink(ref)) {
    const f = parseFileRef(ref);
    return { href: `/api/files/${f.id}`, name: f.name, kind: "upload" };
  }
  let url: URL;
  try {
    url = new URL(ref);
  } catch {
    return { href: ref, name: ref, kind: "link" };
  }
  const host = url.hostname.replace(/^www\./, "");
  const last = (() => {
    const seg = url.pathname.split("/").filter(Boolean).pop() ?? "";
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  })();
  if (/(^|\.)box\.com$/.test(host) || /(^|\.)boxcloud\.com$/.test(host)) {
    const what = /\/folder\//.test(url.pathname) ? "map" : /\/(file|s)\//.test(url.pathname) ? "bestand" : "link";
    return { href: ref, name: `Box-${what}`, kind: "box" };
  }
  if (/(^|\.)sharepoint\.com$/.test(host)) return { href: ref, name: /\.[a-z0-9]{2,5}$/i.test(last) ? last : "SharePoint", kind: "sharepoint" };
  return { href: ref, name: last && last.length < 80 ? `${host}/${last}` : host, kind: "link" };
}

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/);

/** "JJJJ-MM-DD" of "JJJJ-MM-DDTUU:MM" die echt bestaat (geen 31 februari, geen 25:00). */
export function validDate(s: unknown): s is string {
  if (typeof s !== "string" || !dateString.safeParse(s).success) return false;
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return false;
  if (s.length === 16 && (Number(s.slice(11, 13)) > 23 || Number(s.slice(14, 16)) > 59)) return false;
  return true;
}

/**
 * Maximale lengte van een tekstveld, in tekens. Velden staan als jsonb in de rij, dus technisch kan er veel meer in;
 * de grens houdt alleen rijen en zoeken behapbaar. Wie hem overschrijdt krijgt een foutmelding (textTooLong), niet een
 * stil afgekapte waarde.
 */
export const TEXT_MAX_LENGTH = 100_000;

/** Lengtegrens per veldtype met vrije tekst; undefined voor velden zonder tekst. */
export function maxTextLength(type: PropertyType): number | undefined {
  switch (type) {
    case "text":
    case "url":
    case "place":
      return TEXT_MAX_LENGTH;
    case "phone":
      return 40;
    case "email":
      return 254;
    default:
      return undefined;
  }
}

/** Foutmelding als een tekstwaarde te lang is voor zijn veld, anders null. */
export function textTooLong(property: Pick<Property, "name" | "type">, value: unknown): string | null {
  const max = maxTextLength(property.type);
  if (max === undefined || typeof value !== "string" || value.length <= max) return null;
  return `Kolom "${property.name}" is te lang: ${value.length.toLocaleString("nl-NL")} tekens, maximaal ${max.toLocaleString("nl-NL")}. Er is niets opgeslagen.`;
}

/** Controleert en normaliseert een waarde voor een veld. Ongeldige waarden worden null. */
export function cleanValue(property: Property, value: unknown): PropValue {
  const optionIds = new Set((property.options ?? []).map((o) => o.id));
  switch (property.type) {
    case "text":
    case "url":
    case "place":
      // Te lange tekst wordt bij het schrijven al geweigerd (textTooLong); dit is alleen een vangnet.
      return typeof value === "string" ? value.slice(0, TEXT_MAX_LENGTH) : null;
    case "phone":
      return typeof value === "string" ? value.replace(/[^\d+()\-\s.]/g, "").slice(0, 40) : null;
    case "email":
      return typeof value === "string" ? value.trim().slice(0, 254) : null;
    case "files":
      // Elk bestand als "bestand-id/naam" (het bestand zelf staat in de tabel files, bij de pagina van de rij), of als
      // https-link naar Box of SharePoint (R43).
      return Array.isArray(value) ? [...new Set(value.filter(isFileValue))].slice(0, 30) : [];
    case "relation":
      return Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)))].slice(0, 100) : [];
    case "id":
      return typeof value === "number" && Number.isInteger(value) ? value : null;
    case "rollup":
    case "formula":
    case "timeTracking":
    case "createdTime":
    case "lastEditedTime":
    case "createdBy":
    case "lastEditedBy":
    case "completedTime":
      return null; // wordt uitgerekend (Afgerond op: door de server bijgehouden), niet door jou ingevuld
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? value : null;
    case "checkbox":
      return value === true;
    case "select":
    case "status":
      return typeof value === "string" && optionIds.has(value) ? value : null;
    case "multiSelect":
      return Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === "string" && optionIds.has(v)))] : [];
    case "person":
      return Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === "string"))].slice(0, 20) : [];
    case "date": {
      const v = value as DateValue | null;
      if (!v || !validDate(v.start)) return null;
      // Een einde moet bestaan en mag niet vóór het begin liggen; anders alleen het begin.
      const end = v.end && validDate(v.end) && v.end.slice(0, 10) >= v.start.slice(0, 10) ? v.end : null;
      return end ? { start: v.start, end } : { start: v.start };
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Datums (alles in lokale kalenderdagen "JJJJ-MM-DD")
// ---------------------------------------------------------------------------------------------

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}
export function dayOf(value: PropValue): string | null {
  const v = value as DateValue | null;
  return v && typeof v === "object" && "start" in v ? v.start.slice(0, 10) : null;
}
/** Maandag van de week waarin `day` valt. */
export function weekStart(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const offset = (date.getDay() + 6) % 7;
  return addDays(day, -offset);
}

/** Aantal kalenderdagen van a naar b. */
export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = a.slice(0, 10).split("-").map(Number);
  const [by, bm, bd] = b.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** Tijdlijn: nieuwe datumwaarde na slepen: `mode` bepaalt wat er schuift. Begin na eind kan niet. */
export function shiftDate(v: DateValue, mode: "move" | "start" | "end", days: number): DateValue {
  const startDay = v.start.slice(0, 10);
  const endDay = (v.end ?? v.start).slice(0, 10);
  const keep = (s: string, day: string) => day + s.slice(10);
  if (mode === "move") return { start: keep(v.start, addDays(startDay, days)), ...(v.end ? { end: keep(v.end, addDays(endDay, days)) } : {}) };
  if (mode === "start") {
    const next = addDays(startDay, days);
    const start = next > endDay ? endDay : next;
    return start === endDay && !v.end ? { start: keep(v.start, start) } : { start: keep(v.start, start), end: v.end ?? endDay };
  }
  const next = addDays(endDay, days);
  const end = next < startDay ? startDay : next;
  return end === startDay ? { start: v.start } : { start: v.start, end: v.end ? keep(v.end, end) : end };
}

/** Het veld "Wacht op" voor afhankelijkheden in de tijdlijn (een relatie naar de eigen database). */
export function dependencyProperty(schema: DbSchema, databaseId: string): Property | null {
  return schema.properties.find((p) => p.type === "relation" && p.dependsOn && p.relation?.databaseId === databaseId) ?? null;
}

/**
 * Afhankelijkheden doorschuiven (zoals in Monday): als een item verschuift of langer duurt, schuiven items die erop
 * wachten mee, zodat ze pas de dag na het eind beginnen. Hun duur blijft gelijk. Items die al later beginnen, blijven
 * staan. Rondjes (A wacht op B wacht op A) worden niet eindeloos gevolgd.
 * Geeft de nieuwe datumwaarden van de items die verschuiven (niet van het item zelf).
 */
export function cascadeDependencies(
  rows: Row[],
  dateProp: string,
  depProp: string,
  changedId: string,
  changedValue: DateValue,
): Map<string, DateValue> {
  const values = new Map<string, DateValue>();
  for (const r of rows) {
    const v = r.props[dateProp] as DateValue | null;
    if (v && typeof v === "object" && "start" in v) values.set(r.id, v);
  }
  values.set(changedId, changedValue);
  const waitsOn = new Map<string, string[]>();
  for (const r of rows) {
    const deps = r.props[depProp];
    if (Array.isArray(deps)) for (const d of deps as string[]) waitsOn.set(d, [...(waitsOn.get(d) ?? []), r.id]);
  }
  const out = new Map<string, DateValue>();
  const queue = [changedId];
  const seen = new Set<string>([changedId]);
  while (queue.length) {
    const id = queue.shift()!;
    const v = values.get(id);
    if (!v) continue;
    const end = (v.end ?? v.start).slice(0, 10);
    for (const next of waitsOn.get(id) ?? []) {
      if (seen.has(next)) continue;
      const nv = values.get(next);
      if (!nv) continue;
      const start = nv.start.slice(0, 10);
      if (start > end) continue;
      const shift = diffDays(start, addDays(end, 1));
      const moved = shiftDate(nv, "move", shift);
      values.set(next, moved);
      out.set(next, moved);
      seen.add(next);
      queue.push(next);
    }
  }
  return out;
}

/** Items die beginnen vóór (of op) het eind van iets waarop ze wachten. */
export function dependencyConflicts(rows: Row[], dateProp: string, depProp: string): Set<string> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const bad = new Set<string>();
  for (const r of rows) {
    const v = r.props[dateProp] as DateValue | null;
    const deps = r.props[depProp];
    if (!v || !Array.isArray(deps)) continue;
    for (const d of deps as string[]) {
      const dv = byId.get(d)?.props[dateProp] as DateValue | null | undefined;
      if (dv && v.start.slice(0, 10) <= (dv.end ?? dv.start).slice(0, 10)) bad.add(r.id);
    }
  }
  return bad;
}

/** Het veld dat subitems aan hun hoofditem koppelt (een relatie naar de eigen database). */
export function subitemProperty(schema: DbSchema, databaseId: string): Property | null {
  return schema.properties.find((p) => p.type === "relation" && p.subitems && p.relation?.databaseId === databaseId) ?? null;
}

/**
 * Subitems aanzetten op een bord, zoals in Monday: het verborgen veld Hoofditem, en eigen kolommen voor de subitems
 * (Eigenaar, Status en Deadline). De kolommen die er al waren, horen vanaf nu bij de items. De status van de subitems
 * krijgt dezelfde keuzes als die van de items, zodat Klaar overal Klaar is.
 */
export function startSubitems(schema: DbSchema, databaseId: string): { schema: DbSchema; prop: Property } {
  const existing = subitemProperty(schema, databaseId);
  if (existing) return { schema, prop: existing };
  const groupId = schema.board?.groupProperty;
  const prop: Property = { id: newId("p"), name: "Hoofditem", type: "relation", relation: { databaseId }, subitems: true };
  const itemStatus = schema.properties.find((p) => p.type === "status" && p.id !== groupId);
  const statusOptions: Option[] = itemStatus?.options?.length ? itemStatus.options.map((o) => ({ ...o })) : standardStatusOptions();
  const own: Property[] = [
    { id: newId("p"), name: "Eigenaar", type: "person", level: "subitem" },
    { id: newId("p"), name: "Status", type: "status", options: statusOptions, ...(itemStatus?.defaultOption ? { defaultOption: itemStatus.defaultOption } : {}), level: "subitem" },
    { id: newId("p"), name: "Deadline", type: "date", level: "subitem" },
  ];
  const properties = [
    ...schema.properties.map((p) => (p.id === groupId || p.level ? p : { ...p, level: "item" as const })),
    prop,
    ...own,
  ];
  return { schema: { ...schema, properties }, prop };
}

/** Is deze rij een subitem? (Het veld Hoofditem is gevuld.) Zonder bord met subitems: nee. */
export function isSubitemRow(schema: DbSchema, props: Props | null | undefined): boolean {
  const prop = schema.properties.find((p) => p.type === "relation" && p.subitems);
  if (!prop) return false;
  const v = props?.[prop.id];
  return Array.isArray(v) && v.length > 0;
}

/** Hoort deze kolom bij een item (of juist bij een subitem)? Een kolom zonder niveau hoort bij allebei. */
export function columnFits(p: Property, subitem: boolean): boolean {
  return subitem ? p.level !== "item" : p.level !== "subitem";
}

/** Het schema zoals een item of subitem het ziet: alleen de kolommen van dat niveau. */
export function schemaForLevel(schema: DbSchema, subitem: boolean): DbSchema {
  if (!schema.properties.some((p) => p.level)) return schema;
  return { ...schema, properties: schema.properties.filter((p) => columnFits(p, subitem)) };
}

/** Hoofditem → subitems. Een rij is alleen een subitem als zijn hoofditem er ook (nog) is, en niet zichzelf. */
export function subitemsOf(rows: Row[], prop: Property | null): Map<string, Row[]> {
  const map = new Map<string, Row[]>();
  if (!prop) return map;
  const ids = new Set(rows.map((r) => r.id));
  for (const r of rows) {
    const v = r.props[prop.id];
    const parent = Array.isArray(v) ? (v[0] as string | undefined) : undefined;
    if (!parent || parent === r.id || !ids.has(parent)) continue;
    map.set(parent, [...(map.get(parent) ?? []), r]);
  }
  return map;
}

// ---------------------------------------------------------------------------------------------
// Filteren, sorteren, groeperen
// ---------------------------------------------------------------------------------------------

export interface Context {
  /** Vandaag, als "JJJJ-MM-DD". */
  today: string;
  /** Id van de ingelogde gebruiker, voor "ben ik". */
  me: string;
  /** Gebruiker-id → naam, om op personen te sorteren (op naam, niet op id). */
  people?: Record<string, string>;
  /** Gekoppelde databases (rij-titels), om op een relatie te sorteren. */
  related?: Record<string, { rows: { id: string; title: string }[] }>;
}

function valueOf(row: Row, property: string): PropValue {
  return property === "title" ? row.title : (row.props[property] ?? null);
}

function isEmpty(v: PropValue): boolean {
  return v === null || v === "" || (Array.isArray(v) && v.length === 0) || v === false;
}

export function statusGroupOf(property: Property | undefined, value: PropValue): StatusGroup | null {
  if (!property || property.type !== "status" || typeof value !== "string") return null;
  return property.options?.find((o) => o.id === value)?.group ?? null;
}

export function matches(row: Row, filter: Filter, schema: DbSchema, ctx: Context): boolean {
  const v = valueOf(row, filter.property);
  const prop = schema.properties.find((p) => p.id === filter.property);
  const needle = typeof filter.value === "string" ? filter.value.toLowerCase() : filter.value;
  const day = dayOf(v);
  switch (filter.op) {
    case "isEmpty":
      return isEmpty(v);
    case "isNotEmpty":
      return !isEmpty(v);
    case "contains":
      if (Array.isArray(v)) return v.includes(filter.value as string);
      return typeof v === "string" && typeof needle === "string" && v.toLowerCase().includes(needle);
    case "notContains":
      if (Array.isArray(v)) return !v.includes(filter.value as string);
      return !(typeof v === "string" && typeof needle === "string" && v.toLowerCase().includes(needle));
    case "is":
      return v === filter.value;
    case "isNot":
      return v !== filter.value;
    case "eq":
      return typeof v === "number" && v === Number(filter.value);
    case "gt":
      return typeof v === "number" && v > Number(filter.value);
    case "lt":
      return typeof v === "number" && v < Number(filter.value);
    case "checked":
      return v === true;
    case "unchecked":
      return v !== true;
    case "today":
      return day === ctx.today;
    case "overdue":
      return day !== null && day < ctx.today;
    case "onOrBeforeToday":
      return day !== null && day <= ctx.today;
    // Vandaag en de 6 dagen erna: 7 dagen, net als "Volgende 7 dagen" in Notities & taken.
    case "next7":
      return day !== null && day >= ctx.today && day <= addDays(ctx.today, 6);
    case "thisWeek": {
      const start = weekStart(ctx.today);
      return day !== null && day >= start && day <= addDays(start, 6);
    }
    case "isMe":
      return Array.isArray(v) && v.includes(ctx.me);
    // "Niet klaar" = nog open: klaar of gesloten (geannuleerd) telt niet als open.
    case "notDone":
      return !isFinishedGroup(statusGroupOf(prop, v));
    case "done":
      return statusGroupOf(prop, v) === "done";
    case "isAnyOf":
    case "isNoneOf": {
      const wanted = Array.isArray(filter.value) ? filter.value.filter((x): x is string => typeof x === "string") : typeof filter.value === "string" ? [filter.value] : [];
      // Zonder gekozen keuzes doet het filter niets, zoals een half ingevuld filter in Notion.
      if (!wanted.length) return true;
      const hit = Array.isArray(v) ? v.some((x) => wanted.includes(x)) : typeof v === "string" && wanted.includes(v);
      return filter.op === "isAnyOf" ? hit : !hit;
    }
    case "inGroup":
      if (typeof filter.value !== "string" || !filter.value) return true;
      return statusGroupOf(prop, v) === filter.value;
  }
}

function sortKey(row: Row, property: string, schema: DbSchema, ctx: Context): string | number {
  const v = valueOf(row, property);
  const prop = schema.properties.find((p) => p.id === property);
  if (prop && (prop.type === "select" || prop.type === "status")) {
    // Op de volgorde van de keuzes, niet alfabetisch.
    const i = prop.options?.findIndex((o) => o.id === v) ?? -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  }
  // Een vinkje dat nooit is aangeraakt, is gewoon niet aangevinkt (niet "leeg" onderaan).
  if (prop?.type === "checkbox") return v === true ? 1 : 0;
  // Personen, meerkeuze en relaties op wat je ziet (namen, keuzes, titels), niet op de interne id's.
  if (prop && Array.isArray(v)) {
    const ids = v as string[];
    const names =
      prop.type === "person" || prop.type === "createdBy" || prop.type === "lastEditedBy"
        ? ids.map((id) => ctx.people?.[id] ?? "")
        : prop.type === "multiSelect"
          ? ids.map((id) => prop.options?.find((o) => o.id === id)?.name ?? "")
          : prop.type === "relation" && prop.relation
            ? ids.map((id) => ctx.related?.[prop.relation!.databaseId]?.rows.find((r) => r.id === id)?.title ?? "")
            : ids;
    return names.filter(Boolean).join(", ").toLowerCase();
  }
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (Array.isArray(v)) return v.join(",");
  if (v && typeof v === "object") return v.start;
  return (v ?? "").toString().toLowerCase();
}

const NL_COLLATOR = new Intl.Collator("nl", { sensitivity: "base", numeric: true });

export function applyView(rows: Row[], view: View, schema: DbSchema, ctx: Context): Row[] {
  if (!view.filters.length && !view.sorts.length) return rows;
  let out = view.filters.length ? rows.filter((r) => view.filters.every((f) => matches(r, f, schema, ctx))) : rows;
  if (view.sorts.length) {
    out = [...out].sort((a, b) => {
      for (const s of view.sorts) {
        const ka = sortKey(a, s.property, schema, ctx);
        const kb = sortKey(b, s.property, schema, ctx);
        // Lege waarden altijd onderaan.
        const ea = ka === "" ? 1 : 0;
        const eb = kb === "" ? 1 : 0;
        if (ea !== eb) return ea - eb;
        // Tekst op zijn Nederlands (Émile bij de e, hoofdletters maken niet uit).
        const c = typeof ka === "string" && typeof kb === "string" ? NL_COLLATOR.compare(ka, kb) : ka < kb ? -1 : ka > kb ? 1 : 0;
        if (c) return s.dir === "asc" ? c : -c;
      }
      return 0;
    });
  }
  return out;
}

export interface Group {
  /** Optie-id, gebruiker-id, "true"/"false", of "" voor "leeg". */
  key: string;
  label: string;
  color: Color;
  rows: Row[];
}

/** Velden waarop een bord of tabel gegroepeerd kan worden. */
/**
 * TickTick-weergave (alleen voor notities): lijsten links (de opties van een keuzeveld), notities in het midden en de
 * gekozen notitie rechts in de editor. Vastzetten is een vinkje "Vastgezet", zodat het ook via de API en MCP werkt.
 */
export const PIN_PROPERTY_NAME = "Vastgezet";

/** De TickTick-weergave wordt alleen aangeboden bij notitiedatabases (naam met "notitie" of "notes"). */
export function isNotesDatabase(title: string | null | undefined): boolean {
  return /notitie|notes?\b/i.test(title ?? "");
}

/** Een keuzeveld dat lijsten kan leveren (niet het veld Prioriteit, dat Homebase voor taken aanmaakt). */
const isListCandidate = (p: Property) => p.type === "select" && p.name.trim().toLowerCase() !== "prioriteit";

/** Het keuzeveld waarvan de opties de lijsten zijn: het gekozen groepeerveld, anders het eerste keuzeveld. */
export function noteListProperty(schema: DbSchema, view: View): Property | null {
  const chosen = schema.properties.find((p) => p.id === view.groupBy && p.type === "select");
  return chosen ?? schema.properties.find(isListCandidate) ?? null;
}

/** De TickTick-weergave van een database, of een standaardweergave als die er (nog) niet is (scherm Notities). */
export function notesViewOf(schema: DbSchema): View {
  const own = schema.views.find((v) => v.type === "ticktick");
  if (own) return own;
  return { id: "notities", name: "Notities", type: "ticktick", filters: [], sorts: [], groupBy: schema.properties.find(isListCandidate)?.id ?? null };
}

/** Het vinkje waarmee een notitie is vastgezet, of null als het (nog) niet bestaat. */
export function notePinProperty(schema: DbSchema): Property | null {
  return schema.properties.find((p) => p.type === "checkbox" && p.name.trim().toLowerCase() === PIN_PROPERTY_NAME.toLowerCase()) ?? null;
}

export function groupableProperties(schema: DbSchema): Property[] {
  return schema.properties.filter((p) => ["select", "status", "person", "checkbox", "multiSelect"].includes(p.type));
}

export function groupRows(rows: Row[], property: Property, people: Record<string, string> = {}): Group[] {
  if (property.type === "checkbox") {
    return [
      { key: "false", label: "Niet aangevinkt", color: "gray", rows: rows.filter((r) => r.props[property.id] !== true) },
      { key: "true", label: "Aangevinkt", color: "green", rows: rows.filter((r) => r.props[property.id] === true) },
    ];
  }
  if (property.type === "person") {
    const keys = new Set<string>();
    rows.forEach((r) => ((r.props[property.id] as string[] | null) ?? []).forEach((k) => keys.add(k)));
    const groups: Group[] = [...keys].map((k) => ({
      key: k,
      label: people[k] ?? "Onbekend",
      color: "blue",
      rows: rows.filter((r) => ((r.props[property.id] as string[] | null) ?? []).includes(k)),
    }));
    groups.push({ key: "", label: "Niemand", color: "gray", rows: rows.filter((r) => isEmpty(r.props[property.id] ?? null)) });
    return groups;
  }
  const multi = property.type === "multiSelect";
  const groups: Group[] = (property.options ?? []).map((o) => ({
    key: o.id,
    label: o.name,
    color: o.color,
    rows: rows.filter((r) => (multi ? ((r.props[property.id] as string[] | null) ?? []).includes(o.id) : r.props[property.id] === o.id)),
  }));
  groups.unshift({
    key: "",
    label: `Geen ${property.name.toLowerCase()}`,
    color: "gray",
    rows: rows.filter((r) => isEmpty(r.props[property.id] ?? null) || (!multi && !property.options?.some((o) => o.id === r.props[property.id]))),
  });
  return groups;
}

/** De waarde die een rij krijgt als je hem naar een groep sleept (of daarin aanmaakt). */
export function valueForGroup(property: Property, key: string, current: PropValue): PropValue {
  if (property.type === "checkbox") return key === "true";
  if (property.type === "person" || property.type === "multiSelect") {
    if (!key) return [];
    const list = Array.isArray(current) ? current : [];
    return list.includes(key) ? list : [key];
  }
  return key || null;
}

// ---------------------------------------------------------------------------------------------
// Hulpjes
// ---------------------------------------------------------------------------------------------

export function newId(prefix = ""): string {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return prefix + rand.replace(/-/g, "").slice(0, 10);
}

/**
 * Velden weghalen, met alles wat ernaar wees in hetzelfde schema (R41): filters, sorteringen, kleuren, groeperen,
 * datumveld, zichtbare velden, formuliervragen en de deadlinekolom van het bord. Samentellingen die erdoor niets meer
 * hebben, blijven staan (ze tonen dan niets) zodat er niet nog een veld ongemerkt verdwijnt.
 */
export function withoutProperties(schema: DbSchema, ids: Iterable<string>): DbSchema {
  const gone = new Set(ids);
  if (!gone.size) return schema;
  return {
    ...schema,
    properties: schema.properties.filter((p) => !gone.has(p.id)),
    views: schema.views.map((v) => ({
      ...v,
      filters: v.filters.filter((f) => !gone.has(f.property)),
      sorts: v.sorts.filter((x) => !gone.has(x.property)),
      ...(v.colorRules ? { colorRules: v.colorRules.filter((r) => !gone.has(r.property)) } : {}),
      ...(v.groupBy && gone.has(v.groupBy) ? { groupBy: null } : {}),
      ...(v.dateProperty && gone.has(v.dateProperty) ? { dateProperty: null } : {}),
      ...(v.visible ? { visible: v.visible.filter((x) => !gone.has(x)) } : {}),
      ...(v.hidden ? { hidden: v.hidden.filter((x) => !gone.has(x)) } : {}),
      ...(v.form ? { form: { ...v.form, questions: v.form.questions.filter((q) => !gone.has(q.property)) } } : {}),
    })),
    ...(schema.board
      ? {
          board: {
            ...schema.board,
            dueProperty: schema.board.dueProperty && gone.has(schema.board.dueProperty) ? undefined : schema.board.dueProperty,
            ...(schema.board.widths ? { widths: Object.fromEntries(Object.entries(schema.board.widths).filter(([k]) => !gone.has(k))) } : {}),
          },
        }
      : {}),
  };
}

/**
 * Hernoemen is veilig (R41): alles verwijst naar het id van een veld, behalve formules, die `prop("Naam")` gebruiken.
 * Die schuiven hier mee naar de nieuwe naam.
 */
export function renameInFormulas(schema: DbSchema, renames: Map<string, string>): DbSchema {
  if (!renames.size) return schema;
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return {
    ...schema,
    properties: schema.properties.map((p) => {
      if (!p.formula) return p;
      let expression = p.formula.expression;
      for (const [from, to] of renames) {
        expression = expression.replace(new RegExp(`prop\\(\\s*(["'])${esc(from)}\\1\\s*\\)`, "g"), () => `prop("${to.replace(/"/g, '\\"')}")`);
      }
      return expression === p.formula.expression ? p : { ...p, formula: { expression } };
    }),
  };
}

export function firstOfType(schema: DbSchema, type: PropertyType): Property | undefined {
  return schema.properties.find((p) => p.type === type);
}

/** Startwaarden voor een nieuwe rij in een gefilterde weergave, zodat hij niet direct "verdwijnt". */
export function defaultsFromView(view: View, schema: DbSchema, ctx: Context): Props {
  const props: Props = {};
  for (const f of view.filters) {
    const prop = schema.properties.find((p) => p.id === f.property);
    if (!prop) continue;
    if (f.op === "is" && typeof f.value === "string") props[prop.id] = f.value;
    if (f.op === "isAnyOf" && Array.isArray(f.value) && typeof f.value[0] === "string")
      props[prop.id] = prop.type === "multiSelect" ? [f.value[0]] : f.value[0];
    if (f.op === "inGroup" && prop.type === "status") {
      const first = prop.options?.find((o) => o.group === f.value);
      if (first) props[prop.id] = first.id;
    }
    if (f.op === "checked") props[prop.id] = true;
    if ((f.op === "today" || f.op === "onOrBeforeToday" || f.op === "next7" || f.op === "thisWeek") && prop.type === "date")
      props[prop.id] = { start: ctx.today };
    if (f.op === "isMe") props[prop.id] = [ctx.me];
    if (f.op === "contains" && prop.type === "multiSelect" && typeof f.value === "string") props[prop.id] = [f.value];
  }
  return props;
}

/**
 * Vult standaardwaarden aan: een keuze of status met een ingestelde standaard krijgt die; een status zonder standaard
 * de eerste "te doen"-optie.
 */
export function withDefaults(schema: DbSchema, props: Props): Props {
  const out: Props = { ...props };
  for (const p of schema.properties) {
    if ((p.type === "status" || p.type === "select") && !out[p.id] && p.defaultOption && p.options?.some((o) => o.id === p.defaultOption)) {
      out[p.id] = p.defaultOption;
      continue;
    }
    if (p.type === "status" && !out[p.id]) {
      const first = p.options?.find((o) => o.group === "todo") ?? p.options?.[0];
      if (first) out[p.id] = first.id;
    }
  }
  return out;
}

/**
 * "Afgerond op" (R55): komt de status van een rij in de groep klaar, dan krijgt elk veld van dit type het tijdstip;
 * gaat de status terug, dan wordt het leeg. Zo is er geen automatisering "zet datum afgerond" meer nodig. Kijkt naar de
 * eerste statuskolom van het niveau van de rij (item of subitem). Geeft alleen wat er moet veranderen.
 */
export function completedPatch(schema: DbSchema, before: Props, after: Props, stamp: string): Props {
  const fields = schema.properties.filter((p) => p.type === "completedTime");
  if (!fields.length) return {};
  const level = schemaForLevel(schema, isSubitemRow(schema, after));
  const status = firstOfType(level, "status");
  if (!status) return {};
  const wasDone = statusGroupOf(status, before[status.id] ?? null) === "done";
  const isDone = statusGroupOf(status, after[status.id] ?? null) === "done";
  const out: Props = {};
  for (const f of fields) {
    if (!level.properties.some((p) => p.id === f.id)) continue;
    if (isDone && (!wasDone || typeof after[f.id] !== "string")) out[f.id] = stamp;
    else if (!isDone && after[f.id] != null) out[f.id] = null;
  }
  return out;
}
