import { deadlineDag, isTeLaat, vandaagNl } from "@/lib/te-laat";
import { isFinishedGroup, newId, type StatusGroup, type Row, standardStatusOptions, type DbSchema, type Option, type Property, type PropertyType, type Sort, type View, type ViewType } from "@/lib/db-model";
import { statusDueProperty } from "@/lib/notes-model";

/** Vaste waarden en kleine hulpjes van het bord (zonder React), gedeeld door de onderdelen in deze map. */

export const LARGE = 25; // Grotere groepen hebben een eigen verticale schuifbalk.

/** Ook vijftig kleine groepen vormen samen een groot bord. Schat de ruimte voor de kop en
 * invoerregel mee. Bij weinig resultaten staan alle treffers meteen in de pagina, ook onderaan. */
export function deferredTables(groups: string[], rows: Map<string, Row[]>, collapsed: Set<string>, regrouped: boolean) {
  const count = (id: string) => rows.get(id)?.length ?? 0;
  const total = groups.reduce((sum, id) => sum + count(id), 0);
  const defer = new Set<string>();
  let space = 0;
  for (const id of groups) {
    const n = count(id);
    if ((regrouped && !n) || collapsed.has(regrouped ? `rg-${id}` : id)) continue;
    if (space >= 20 && (total > LARGE || (!n && groups.length > 8))) defer.add(id);
    space += 3 + n;
  }
  return defer;
}

export const DRAG = "application/x-homebase-item";
/** Een subitem slepen (#62): naar een ander hoofditem, ook in een andere groep, of tussen de subitems. */
export const SUB_DRAG = "application/x-homebase-subitem";

/** Hoe er nu op deze kolom gesorteerd wordt (alleen de eerste sortering telt, zoals het pijltje in de kop laat zien). */
export function sortDir(sorts: Sort[], property: string): Sort["dir"] | null {
  return sorts[0]?.property === property ? sorts[0].dir : null;
}

/**
 * Klikken op het sorteerpijltje in een kolomkop, zoals in Monday: oplopend, dan aflopend, dan niet meer gesorteerd.
 * Een andere kolom aanklikken vervangt de sortering. Meerdere sorteringen tegelijk kan in de werkbalk.
 */
export function nextHeaderSort(sorts: Sort[], property: string): Sort[] {
  const dir = sortDir(sorts, property);
  if (dir === "asc") return [{ ...sorts[0]!, property, dir: "desc" }];
  if (dir === "desc") return [];
  return [{ property, dir: "asc" }];
}

/** Categorieën in de kolomkiezer, zoals in Monday (plan 2.3). */
export const COLUMN_GROUPS = ["Basis", "Handig", "Koppelen en berekenen", "Automatisch", "Pakketjes"] as const;
export type ColumnGroup = (typeof COLUMN_GROUPS)[number];

export interface ColumnChoice {
  key: string;
  label: string;
  /** Korte uitleg, ook om op te zoeken. */
  hint: string;
  group: ColumnGroup;
  /** Het type van de kolom (voor het icoon). */
  type: PropertyType;
  /** Vraagt eerst instellingen (welk bord, welke formule). */
  setup?: boolean;
  /** Andere woorden waarop je hem vindt (de Monday-naam). */
  also?: string;
}

/** Alle kolommen die je op een bord kunt toevoegen. De volgorde is die van Monday. */
export const COLUMN_CHOICES: ColumnChoice[] = [
  { key: "status", type: "status", label: "Status", hint: "Waar staat het? Gekleurde vlakken, zoals Bezig en Klaar", group: "Basis" },
  { key: "person", type: "person", label: "Persoon", hint: "Wie is eigenaar of doet mee", group: "Basis", also: "people eigenaar" },
  { key: "date", type: "date", label: "Datum", hint: "Een dag, met tijd of een einddatum als je wilt. Een deadline is altijd één dag", group: "Basis", also: "timeline tijdlijn looptijd" },
  { key: "text", type: "text", label: "Tekst", hint: "Vrije tekst", group: "Basis", also: "long text" },
  { key: "number", type: "number", label: "Getal", hint: "Bedragen, aantallen, percentages", group: "Basis", also: "numbers euro" },
  { key: "select", type: "select", label: "Label", hint: "Eén keuze uit een lijst", group: "Basis" },
  { key: "multiSelect", type: "multiSelect", label: "Dropdown", hint: "Meerdere keuzes, zoals kanalen of landen", group: "Basis", also: "meerkeuze tags" },
  { key: "priority", type: "select", label: "Prioriteit", hint: "Kritiek, Hoog, Middel of Laag", group: "Basis", also: "priority" },
  { key: "checkbox", type: "checkbox", label: "Vinkje", hint: "Ja of nee", group: "Basis", also: "checkbox" },
  { key: "url", type: "url", label: "Link", hint: "Een webadres", group: "Handig" },
  { key: "files", type: "files", label: "Bestanden", hint: "Een link naar Box, of een kleine bijlage", group: "Handig", also: "files box" },
  { key: "email", type: "email", label: "E-mail", hint: "Een mailadres", group: "Handig" },
  { key: "phone", type: "phone", label: "Telefoon", hint: "Een telefoonnummer", group: "Handig" },
  { key: "place", type: "place", label: "Plaats", hint: "Een adres, opent in Google Maps", group: "Handig", also: "location" },
  { key: "timeTracking", type: "timeTracking", label: "Tijdregistratie", hint: "Timer per item, met het totaal", group: "Handig", also: "time tracking uren" },
  { key: "id", type: "id", label: "Item-ID", hint: "Vast nummer per item, zoals CAMP-12", group: "Handig", also: "item id nummer" },
  { key: "relation", type: "relation", label: "Bord koppelen", hint: "Koppel items aan items op een ander bord", group: "Koppelen en berekenen", setup: true, also: "connect boards relatie" },
  { key: "rollup", type: "rollup", label: "Spiegelen", hint: "Toon of tel een kolom van gekoppelde items", group: "Koppelen en berekenen", setup: true, also: "mirror samentelling rollup" },
  { key: "formula", type: "formula", label: "Formule", hint: "Reken met andere kolommen, zoals prop(\"Budget\") * 2", group: "Koppelen en berekenen", setup: true, also: "formula" },
  { key: "createdTime", type: "createdTime", label: "Gemaakt op", hint: "Wanneer het item gemaakt is", group: "Automatisch", also: "creation log" },
  { key: "createdBy", type: "createdBy", label: "Gemaakt door", hint: "Wie het item gemaakt heeft", group: "Automatisch", also: "creation log" },
  { key: "lastEditedTime", type: "lastEditedTime", label: "Laatst bewerkt", hint: "Wanneer het laatst iets veranderde", group: "Automatisch", also: "last updated" },
  { key: "completedTime", type: "completedTime", label: "Afgerond op", hint: "Wanneer de status op klaar kwam; leeg als hij terug gaat", group: "Automatisch", also: "completion date datum afgerond klaar" },
  { key: "lastEditedBy", type: "lastEditedBy", label: "Laatst bewerkt door", hint: "Wie het laatst iets veranderde", group: "Automatisch", also: "last updated" },
  { key: "deadlineStatus", type: "date", label: "Deadline met status", hint: "Een deadline die rood wordt als hij verlopen is en het item nog niet klaar is", group: "Pakketjes", also: "date status combo" },
];

/** Zoeken in de kolomkiezer: op naam, uitleg en de Monday-naam. */
export function findColumnChoices(q: string): ColumnChoice[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return COLUMN_CHOICES;
  return COLUMN_CHOICES.filter((c) => {
    const hay = `${c.label} ${c.hint} ${c.also ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** De kant-en-klare keuzes van een kolom Prioriteit. */
export const priorityPreset = (): Option[] => [
  { id: newId("o"), name: "Kritiek", color: "red" },
  { id: newId("o"), name: "Hoog", color: "orange" },
  { id: newId("o"), name: "Middel", color: "yellow" },
  { id: newId("o"), name: "Laag", color: "blue" },
];

export function newColumn(type: PropertyType, label: string): Property {
  const base: Property = { id: newId("p"), name: label, type };
  if (type === "status")
    return { ...base, options: standardStatusOptions() };
  if (type === "select" || type === "multiSelect") return { ...base, options: [] };
  if (type === "formula") return { ...base, formula: { expression: "" } };
  return base;
}

/** Een unieke naam voor een nieuwe kolom: "Datum", dan "Datum 2". */
export function freeName(schema: DbSchema, name: string): string {
  const taken = new Set(schema.properties.map((p) => p.name.trim().toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
}

/**
 * Een gekozen kolom toevoegen (zonder instellingen; die met `setup` gaan via het tweede scherm). "Deadline met
 * status" voegt een datumkolom Deadline toe (en een status als het bord er nog geen heeft), en maakt die datum de
 * deadline van het bord.
 */
export function addChoice(schema: DbSchema, choice: ColumnChoice, level?: Property["level"]): DbSchema {
  const lvl = level ? { level } : {};
  if (choice.key === "priority") return withColumn(schema, { ...newColumn("select", freeName(schema, "Prioriteit")), options: priorityPreset(), ...lvl });
  if (choice.key === "deadlineStatus") {
    let next = schema;
    const hasStatus = schema.properties.some((p) => p.type === "status" && p.id !== schema.board?.groupProperty && (!level || !p.level || p.level === level));
    if (!hasStatus) next = withColumn(next, { ...newColumn("status", freeName(next, "Status")), ...lvl });
    const due = { ...newColumn("date", freeName(next, "Deadline")), ...lvl };
    next = withColumn(next, due);
    return next.board ? { ...next, board: { ...next.board, dueProperty: due.id } } : next;
  }
  return withColumn(schema, { ...newColumn(choice.type, freeName(schema, choice.label)), ...lvl });
}

/** Een kolom toevoegen of weghalen, en de weergaven (voor de tabel elders) netjes meenemen. */
export function withColumn(schema: DbSchema, col: Property): DbSchema {
  return {
    ...schema,
    properties: [...schema.properties, col],
    views: schema.views.map((v) => (v.visible ? { ...v, visible: [...v.visible, col.id] } : v)),
  };
}

/**
 * Deadline met status (plan 2.3): de deadlinecel kleurt rood als de dag voorbij is en het item niet klaar is, en
 * krijgt een vinkje als het item klaar is. Bij een looptijd telt de einddatum.
 */
export function dueState(value: unknown, statusGroup: string | null, today: string): "late" | "done" | null {
  if (statusGroup === "done") return value ? "done" : null;
  if (statusGroup === "closed") return null;
  // Eén telregel voor "te laat" (F7): src/lib/te-laat.ts.
  return isTeLaat(value, today) ? "late" : null;
}

/** Een regel in een groep zoals de tellers hem zien: de statusgroep en de deadline. */
export interface CountedRow {
  group: StatusGroup | null | undefined;
  due: unknown;
}

/** Open en te laat over regels die al naar statusgroep en deadline zijn vertaald (ook geplaatste items, BO-12). */
export function countOpenLate(rows: Iterable<CountedRow>, today: string) {
  let open = 0;
  let late = 0;
  for (const row of rows) {
    if (isFinishedGroup(row.group)) continue;
    open++;
    if (isTeLaat(row.due, today)) late++;
  }
  return { open, late };
}

/** Een item van dit bord als getelde regel. */
export function countedRow(row: Pick<Row, "props">, status: Property | undefined, dueId: string | undefined): CountedRow {
  const value = status ? row.props[status.id] : null;
  const group = status && typeof value === "string" ? status.options?.find((o) => o.id === value)?.group : undefined;
  return { group, due: dueId ? row.props[dueId] : null };
}

/** De kop telt de zichtbare hoofditems in deze weergave. Een gestopt item telt
 * net als in het bordenoverzicht niet meer mee bij open of te laat. `extra`: geplaatste items van een ander bord. */
export function groupCounts(rows: Pick<Row, "props">[], status: Property, dueId: string | undefined, today: string, extra: CountedRow[] = []) {
  return countOpenLate([...rows.map((r) => countedRow(r, status, dueId)), ...(dueId ? extra : extra.map((e) => ({ ...e, due: null })))], today);
}

/**
 * De voet onder de deadlinekolom (besluit 26, BO-14): eerste en laatste deadline en hoeveel er te laat zijn, met
 * dezelfde regel en dezelfde "vandaag" als de kop. Afgeronde items tellen niet als te laat.
 */
export function dueSummary(rows: CountedRow[], today: string): { first: string; last: string; late: number } | null {
  let first = "";
  let last = "";
  for (const r of rows) {
    const day = deadlineDag(r.due);
    if (!day) continue;
    if (!first || day < first) first = day;
    if (!last || day > last) last = day;
  }
  if (!first) return null;
  return { first, last, late: countOpenLate(rows, today).late };
}

/** Vandaag in Nederland, als JJJJ-MM-DD. */
export const todayNl = () => vandaagNl();

// ---------------------------------------------------------------------------------------------
// Weergaven en werkbalk (plan 2.1: "Opgeslagen weergaven per bord" en "Werkbalk")
// ---------------------------------------------------------------------------------------------

/** De weergaven die een bord kent. */
export const BOARD_VIEW_TYPES: ViewType[] = ["table", "board", "calendar", "timeline", "form"];
export const BOARD_VIEW_LABELS: Partial<Record<ViewType, string>> = { table: "Hoofdtabel", board: "Kanban", calendar: "Kalender", timeline: "Tijdlijn", form: "Formulier" };

export interface BoardTab {
  /** Het id van de weergave, of het type voor een ingebouwde weergave zonder eigen instellingen. */
  key: string;
  label: string;
  type: ViewType;
  view?: View;
  /** Ingebouwde *Mijn weergave*: alleen jouw items. */
  mine?: boolean;
}

/**
 * De tabbladen van een bord: de opgeslagen weergaven, plus de ingebouwde Hoofdtabel, Tijdlijn en Formulier als het
 * bord daar (nog) geen eigen weergave van heeft. Zo heeft elk bord die drie, zoals vroeger.
 */
export function boardTabs(schema: DbSchema): BoardTab[] {
  const saved = schema.views.filter((v) => BOARD_VIEW_TYPES.includes(v.type));
  const tabs: BoardTab[] = saved.map((v) => ({ key: v.id, label: v.name || BOARD_VIEW_LABELS[v.type] || "Weergave", type: v.type, view: v }));
  if (!saved.some((v) => v.type === "table")) tabs.unshift({ key: "table", label: "Hoofdtabel", type: "table" });
  // Mijn weergave staat er altijd, direct na de laatste tabel, tenzij een opgeslagen weergave hem al is.
  if (!saved.some((v) => v.mine)) {
    const at = tabs.map((t) => t.type).lastIndexOf("table") + 1;
    tabs.splice(at, 0, { key: "mine", label: "Mijn weergave", type: "table", mine: true });
  }
  if (!saved.some((v) => v.type === "timeline")) tabs.push({ key: "timeline", label: "Tijdlijn", type: "timeline" });
  if (!saved.some((v) => v.type === "form")) tabs.push({ key: "form", label: "Formulier", type: "form" });
  return tabs;
}

/** Een tabblad op sleutel (een weergave-id of een ingebouwde naam), anders het eerste. Oude opgeslagen keuzes ("table") werken ook. */
export function pickTab(tabs: BoardTab[], key: string | null): BoardTab {
  return tabs.find((t) => t.key === key)
    ?? (key === "mine" ? tabs.find((t) => t.view?.mine) : undefined)
    ?? tabs.find((t) => t.type === key && !t.mine && !t.view?.mine)
    ?? tabs.find((t) => t.type === key)
    ?? tabs[0]!;
}

/** Een nieuwe weergave voor een bord, met verstandige instellingen. */
export function newBoardView(schema: DbSchema, type: ViewType): View {
  const taken = new Set(schema.views.map((v) => v.name.toLowerCase()));
  const base = BOARD_VIEW_LABELS[type] ?? "Weergave";
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
  const gp = schema.board?.groupProperty ?? null;
  const status = schema.properties.find((p) => p.type === "status" && p.level !== "subitem");
  const due = statusDueProperty(schema)?.id ?? null;
  const view: View = { id: newId("v"), name, type, filters: [], sorts: [] };
  if (type === "table") return { ...view, groupBy: gp };
  if (type === "board") return { ...view, groupBy: status?.id ?? gp };
  if (type === "calendar" || type === "timeline") return { ...view, dateProperty: due };
  return view;
}

/** Wat je in de werkbalk aanpast zonder het voor iedereen op te slaan: bewaard in je eigen browser. */
export type ViewDraft = Partial<Pick<View, "filters" | "sorts" | "hidden" | "groupBy" | "dateProperty" | "calendarSources">>;

/** De weergave zoals je hem ziet: de opgeslagen instellingen met jouw aanpassingen erover. */
export function withDraft(view: View, draft: ViewDraft | undefined): View {
  return draft ? { ...view, ...draft } : view;
}

/** Wijkt je eigen versie af van de opgeslagen weergave? */
export function draftDiffers(view: View, draft: ViewDraft | undefined): boolean {
  if (!draft) return false;
  const norm = (v: unknown) => JSON.stringify(v ?? null);
  return (Object.keys(draft) as (keyof ViewDraft)[]).some((k) => {
    const a = draft[k];
    const b = view[k];
    const empty = (x: unknown) => x === undefined || x === null || (Array.isArray(x) && !x.length);
    if (empty(a) && empty(b)) return false;
    return norm(a) !== norm(b);
  });
}

/**
 * Groeperen op (werkbalk): de groepkolom van het bord, of een andere keuze- of statuskolom. Op een bord met
 * rechten per groep kan dat niet (die rechten horen bij de echte groepen).
 */
export function regroupOptions(schema: DbSchema, columns: Property[]): Property[] {
  return columns.filter((c) => (c.type === "status" || c.type === "select") && c.id !== schema.board?.groupProperty);
}
