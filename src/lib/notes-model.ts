/**
 * Notities en taken op één scherm, zoals TickTick (zonder afhankelijkheden van de server, dus ook in de browser).
 *
 * Twee bronnen:
 * - je notitiedatabase: lijsten zijn de opties van een keuzeveld, met type (notitie of taak), kleur, map en weergave;
 *   taken krijgen de velden "Deadline" en "Klaar" (gemaakt zodra ze nodig zijn), vastzetten het vinkje "Vastgezet";
 * - je persoonlijke To Do: één takenlijst, met de bestaande status en datum.
 * Daarnaast (als dat aan staat) de items op borden en in gedeelde databases waar je bij een persoonsveld staat
 * ("Toegewezen aan mij"); die komen uit myTasks in src/lib/databases.ts.
 */
import {
  addDays,
  dayOf,
  firstOfType,
  noteListProperty,
  notePinProperty,
  statusGroupOf,
  isFinishedGroup,
  type DateValue,
  type DbSchema,
  type Option,
  type Property,
  type Row,
  type View,
} from "./db-model";
import { t } from "./teksten";
import { isTeLaat } from "./te-laat";

export const DUE_PROPERTY_NAME = "Deadline";
export const DONE_PROPERTY_NAME = "Klaar";
export const PRIORITY_PROPERTY_NAME = "Prioriteit";
export const REMINDER_PROPERTY_NAME = "Herinnering";
/** Labels (#35): een meerkeuzeveld; de keuzes zijn je labels, om taken en notities op onderwerp te ordenen. */
export const LABELS_PROPERTY_NAME = "Labels";
/** Subtaken (#36): een relatie naar de eigen database, zoals Hoofditem bij subitems op een bord. */
export const PARENT_PROPERTY_NAME = "Hoofdtaak";
/** Zonder tijd herinnert Homebase om 9:00. */
export const REMINDER_DEFAULT_TIME = "09:00";

/** Prioriteit zoals in TickTick: 3 hoog, 2 middel, 1 laag, 0 geen. */
export type Priority = 0 | 1 | 2 | 3;
export const PRIORITIES: { level: Exclude<Priority, 0>; name: string; color: Option["color"] }[] = [
  { level: 3, name: "Hoog", color: "red" },
  { level: 2, name: "Middel", color: "orange" },
  { level: 1, name: "Laag", color: "blue" },
];
export const PRIORITY_NAMES: Record<Priority, string> = { 3: "Hoog", 2: "Middel", 1: "Laag", 0: "Geen" };
export const TODO_LIST = "todo";
/** Kalender en taken uit de werkplek van vóór 1.28. */
export const CALENDAR_LIST = "calendar";
/** Taken van borden en gedeelde databases waar je bij een persoonsveld staat (als dat aan staat). */
export const ASSIGNED_LIST = "assigned";
/** Notities en to-do's die met jou gedeeld zijn, en die jij zelf hebt gedeeld. */
export const SHARED_LIST = "shared";

export type ItemKind = "note" | "task";
/**
 * notes = je Notities; todo = een database met status en datum (To Do, Kalender en taken); assigned = toegewezen;
 * shared = een notitie of to-do van een collega, met jou gedeeld (je kunt niet bij diens lijst, alleen bij dit item).
 */
export type ItemSource = "notes" | "todo" | "assigned" | "shared";
export type ListView = "list" | "board" | "calendar";
export type SmartKey = "all" | "today" | "week" | "inbox" | "pinned" | "assigned" | "shared" | "done";
export const SMART_LISTS: { key: SmartKey; label: string }[] = [
  { key: "all", label: "Alles" },
  { key: "today", label: "Vandaag" },
  { key: "week", label: "Volgende 7 dagen" },
  { key: "inbox", label: "Postvak In" },
  { key: "pinned", label: "Vastgezet" },
  { key: "assigned", label: "Toegewezen aan mij" },
  { key: "shared", label: "Gedeeld" },
  { key: "done", label: "Voltooid" },
];

export interface NoteItem {
  id: string;
  title: string;
  source: ItemSource;
  /** Optie-id van de lijst (notities), TODO_LIST, CALENDAR_LIST, ASSIGNED_LIST of null (Postvak In). */
  listId: string | null;
  /** De database van het item (bij todo en assigned), om te weten waar opslaan heen gaat. */
  dbId?: string;
  kind: ItemKind;
  /** "YYYY-MM-DD" of "YYYY-MM-DDTHH:MM". */
  due: string | null;
  done: boolean;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  /** Bij To Do: de eigen lijst (Algemeen, School, …) als label. */
  tag: { name: string; color: Option["color"] } | null;
  priority: Priority;
  /** Wanneer herinneren: "YYYY-MM-DDTHH:MM" (of een dag, dan om 9:00). */
  reminder: string | null;
  /** Herhaling (alleen taken). */
  repeat: Repeat | null;
  /** Bij toegewezen en gedeelde items: mag je dit item aanpassen? Zonder: zoals de bron. */
  editable?: boolean;
  /** Je eigen notitie of to-do die je met collega's hebt gedeeld: met wie (namen). */
  sharedWith?: string[];
  /** Labels (optie-id's van het veld Labels), alleen in je Notities. */
  labels?: string[];
  /** Subtaak: het id van de hoofdtaak (alleen in je Notities). */
  parentId?: string | null;
}

const byName = (schema: DbSchema, name: string, type: Property["type"]) =>
  schema.properties.find((p) => p.type === type && p.name.trim().toLowerCase() === name.toLowerCase()) ?? null;
export const noteDueProperty = (schema: DbSchema) => byName(schema, DUE_PROPERTY_NAME, "date");
export const noteDoneProperty = (schema: DbSchema) => byName(schema, DONE_PROPERTY_NAME, "checkbox");
/** Namen die op een deadline wijzen, van sterk naar zwak. */
export const DUE_NAMES = ["deadline", "due date", "volgende deadline", "einddatum", "uiterlijk", "datum"];

/**
 * Het deadlineveld van een database met status (To Do, Kalender en taken, borden). Een bord kan het zelf aanwijzen
 * (`board.dueProperty`); anders het datumveld met een naam als Deadline of Due date, en anders het eerste datumveld
 * dat geen Herinnering is. Zo belandt verzetten op een bord met twee datumkolommen (Publicatiedatum en Deadline) in
 * de goede kolom.
 */
export function statusDueProperty(schema: DbSchema): Property | undefined {
  const dates = schema.properties.filter((p) => p.type === "date" && p.name.trim().toLowerCase() !== REMINDER_PROPERTY_NAME.toLowerCase());
  const chosen = schema.board?.dueProperty ? dates.find((p) => p.id === schema.board!.dueProperty) : undefined;
  if (chosen) return chosen;
  for (const name of DUE_NAMES) {
    const hit = dates.find((p) => p.name.trim().toLowerCase() === name);
    if (hit) return hit;
  }
  return dates[0];
}

/**
 * Is een notitie een taak? Overal dezelfde regel (scherm Notities, Overzicht, herinneringen, de overzichtsmail):
 * afgevinkt is altijd een taak; in een lijst beslist het type van de lijst; zonder lijst is hij een taak als hij een
 * deadline heeft.
 */
export function noteIsTask(list: Option | undefined | null, hasDue: boolean, done: boolean): boolean {
  if (done) return true;
  return list ? listKind(list) === "task" : hasDue;
}
export const notePriorityProperty = (schema: DbSchema) => byName(schema, PRIORITY_PROPERTY_NAME, "select");
export const noteLabelsProperty = (schema: DbSchema) => byName(schema, LABELS_PROPERTY_NAME, "multiSelect");
/** Het veld Hoofdtaak: een relatie naar dezelfde database (met `subitems`, zodat een tabel ze ook als subitem toont). */
export const noteParentProperty = (schema: DbSchema) =>
  schema.properties.find((p) => p.type === "relation" && p.subitems && p.name.trim().toLowerCase() === PARENT_PROPERTY_NAME.toLowerCase()) ?? null;
export const noteReminderProperty = (schema: DbSchema) => byName(schema, REMINDER_PROPERTY_NAME, "date");

/** De keuzes van het veld Prioriteit, zoals Homebase het aanmaakt. */
export const priorityOptions = (newId: () => string): Option[] => PRIORITIES.map((p) => ({ id: newId(), name: p.name, color: p.color }));

/** Prioriteit uit de waarde van het veld: op naam (Hoog, Middel, Laag), anders op volgorde van de keuzes. */
export function priorityOf(prop: Property | null, value: unknown): Priority {
  if (!prop || typeof value !== "string") return 0;
  const opts = prop.options ?? [];
  const opt = opts.find((o) => o.id === value);
  if (!opt) return 0;
  const named = PRIORITIES.find((p) => p.name.toLowerCase() === opt.name.trim().toLowerCase());
  if (named) return named.level;
  const i = opts.indexOf(opt);
  return i === 0 ? 3 : i === 1 ? 2 : 1;
}

/** Het optie-id voor een prioriteit (null = geen). */
export function priorityValue(prop: Property, level: Priority): string | null {
  if (!level) return null;
  const opts = prop.options ?? [];
  const name = PRIORITY_NAMES[level].toLowerCase();
  return opts.find((o) => o.name.trim().toLowerCase() === name)?.id ?? opts[3 - level]?.id ?? null;
}

/** Het moment van een herinnering als "YYYY-MM-DDTHH:MM". */
export const reminderAt = (value: string | null): string | null => (value ? (value.length === 10 ? `${value}T${REMINDER_DEFAULT_TIME}` : value.slice(0, 16)) : null);

/** Het type van een lijst: zo ingesteld, anders notitie. */
export const listKind = (o: Option | undefined | null): ItemKind => o?.kind ?? "note";

export function notesItems(schema: DbSchema, view: View, rows: Row[]): NoteItem[] {
  const listProp = noteListProperty(schema, view);
  const pin = notePinProperty(schema);
  const due = noteDueProperty(schema);
  const done = noteDoneProperty(schema);
  const prio = notePriorityProperty(schema);
  const rep = byName(schema, "Herhalen", "text");
  const labelsProp = noteLabelsProperty(schema);
  const labelIds = new Set((labelsProp?.options ?? []).map((o) => o.id));
  const parentProp = noteParentProperty(schema);
  const options = listProp?.options ?? [];
  return rows.map((r) => {
    const raw = listProp ? ((r.props[listProp.id] as string | null | undefined) ?? null) : null;
    const opt = options.find((o) => o.id === raw);
    const dueValue = due ? ((r.props[due.id] as DateValue | null | undefined) ?? null) : null;
    const isDone = Boolean(done && r.props[done.id] === true);
    const labels = labelsProp ? r.props[labelsProp.id] : null;
    const parent = parentProp ? r.props[parentProp.id] : null;
    const parentId = Array.isArray(parent) && typeof parent[0] === "string" && parent[0] !== r.id ? parent[0] : null;
    return {
      id: r.id,
      title: r.title,
      source: "notes",
      listId: opt ? opt.id : null,
      // Een subtaak is altijd iets om af te vinken.
      kind: parentId || noteIsTask(opt, Boolean(dueValue), isDone) ? "task" : "note",
      labels: Array.isArray(labels) ? labels.filter((x): x is string => typeof x === "string" && labelIds.has(x)) : [],
      parentId,
      due: dueValue?.start ?? null,
      done: isDone,
      pinned: Boolean(pin && r.props[pin.id] === true),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      tag: null,
      priority: priorityOf(prio, r.props[prio?.id ?? ""]),
      reminder: null, // persoonlijk: uit src/lib/reminders.ts (R8)
      repeat: rep ? parseRepeat(r.props[rep.id]) : null,
    };
  });
}

export function todoItems(schema: DbSchema, rows: Row[], listId: string = TODO_LIST, dbId?: string): NoteItem[] {
  const status = firstOfType(schema, "status");
  const list = schema.properties.find((p) => p.type === "select" && p.name.trim().toLowerCase() !== PRIORITY_PROPERTY_NAME.toLowerCase());
  const prio = notePriorityProperty(schema);
  const rep = byName(schema, "Herhalen", "text");
  const date = statusDueProperty(schema);
  return rows.map((r) => {
    const opt = list?.options?.find((o) => o.id === r.props[list.id]);
    return {
      id: r.id,
      title: r.title,
      source: "todo",
      listId,
      ...(dbId ? { dbId } : {}),
      kind: "task",
      due: date ? ((r.props[date.id] as DateValue | null | undefined)?.start ?? null) : null,
      done: status ? isFinishedGroup(statusGroupOf(status, r.props[status.id] ?? null)) : false,
      pinned: false,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      tag: opt ? { name: opt.name, color: opt.color } : null,
      priority: priorityOf(prio, r.props[prio?.id ?? ""]),
      reminder: null, // persoonlijk: uit src/lib/reminders.ts (R8)
      repeat: rep ? parseRepeat(r.props[rep.id]) : null,
    };
  });
}

export const dueDay = (due: string | null) => (due ? dayOf({ start: due }) : null);

/**
 * Gedeeld met mij (één betekenis, src/lib/gedeeld.ts): een notitie of to-do van een collega die met jou gedeeld is.
 * De slimme lijst Gedeeld toont die apart van wat jij zelf deelde (NT-5).
 */
export const isGedeeldMetMij = (i: Pick<NoteItem, "source">) => i.source === "shared";
/** Door mij gedeeld: je eigen notitie of to-do die je met collega's of een team deelde. */
export const isDoorMijGedeeld = (i: Pick<NoteItem, "source" | "sharedWith">) => i.source !== "shared" && Boolean(i.sharedWith?.length);

/** Hoe dringend: te laat, vandaag, deze week, later. */
export function dueState(due: string | null, today: string): "overdue" | "today" | "week" | "later" | null {
  const d = dueDay(due);
  if (!d) return null;
  if (isTeLaat(d, today)) return "overdue";
  if (d === today) return "today";
  if (d <= addDays(today, 6)) return "week";
  return "later";
}

/** Wat er in een lijst staat. `key` is een slimme lijst, "list:<id>", "folder:<id>" of TODO_LIST. */
export function filterItems(items: NoteItem[], key: string, today: string, folderLists: (folderId: string) => string[] = () => []): NoteItem[] {
  const open = (i: NoteItem) => !(i.kind === "task" && i.done);
  // Subtaken staan onder hun hoofdtaak, niet los in de lijst; alleen in Vandaag en Volgende 7 dagen (iets met een
  // deadline moet je zien). Is de hoofdtaak weg, dan staat de subtaak weer gewoon in de lijst.
  if (key !== "today" && key !== "week") items = topLevel(items);
  switch (key) {
    case "all":
      return items.filter(open);
    // Vandaag en Volgende 7 dagen zijn voor wat je moet doen: alleen taken (een notitie kun je niet afvinken, dus die
    // zou er voor altijd blijven staan).
    case "today":
      return items.filter((i) => open(i) && i.kind === "task" && i.due !== null && dueDay(i.due)! <= today);
    case "week": {
      const last = addDays(today, 6);
      return items.filter((i) => open(i) && i.kind === "task" && i.due !== null && dueDay(i.due)! <= last);
    }
    case "inbox":
      return items.filter((i) => open(i) && i.source === "notes" && i.listId === null);
    case "pinned":
      return items.filter((i) => i.pinned && open(i));
    case "done":
      return items.filter((i) => i.kind === "task" && i.done);
    case "assigned":
      return items.filter((i) => i.source === "assigned" && open(i));
    case "shared":
      return items.filter((i) => (isGedeeldMetMij(i) || isDoorMijGedeeld(i)) && open(i));
    case TODO_LIST:
    case CALENDAR_LIST:
      return items.filter((i) => i.listId === key);
  }
  if (key.startsWith("label:")) return items.filter((i) => open(i) && Boolean(i.labels?.includes(key.slice(6))));
  if (key.startsWith("list:")) return items.filter((i) => i.listId === key.slice(5));
  if (key.startsWith("folder:")) {
    const lists = new Set(folderLists(key.slice(7)));
    return items.filter((i) => i.listId !== null && lists.has(i.listId) && open(i));
  }
  return items.filter(open);
}

/** Tellers voor de zijbalk. Doorloop de open hoofdtaken en notities één keer voor
 * alle labels, lijsten en mappen, ook wanneer iemand tientallen labels heeft. */
export function noteCounts(items: NoteItem[], today: string, lists: Pick<Option, "id" | "folder">[]): Record<string, number> {
  const counts: Record<string, number> = {};
  const open = filterItems(items, "all", today);
  for (const { key } of SMART_LISTS) {
    // Vandaag en de komende week tonen ook subtaken met een eigen deadline.
    const pool = key === "today" || key === "week" ? items : open;
    counts[key] = key === "done" ? 0 : key === "all" ? open.length : filterItems(pool, key, today).length;
  }
  const folderByList = new Map(lists.map(o => [o.id, o.folder]));
  const add = (key: string) => { counts[key] = (counts[key] ?? 0) + 1; };
  for (const item of open) {
    if (item.listId !== null) {
      add(`list:${item.listId}`);
      const folder = folderByList.get(item.listId);
      if (folder) add(`folder:${folder}`);
    }
    if (item.labels?.length) {
      for (const label of new Set(item.labels)) add(`label:${label}`);
    }
  }
  // De oudere To Do en Kalender tellen alle open regels uit hun eigen bron.
  for (const item of items) {
    if (!item.done && (item.listId === TODO_LIST || item.listId === CALENDAR_LIST)) add(item.listId);
  }
  return counts;
}

/** Alles behalve subtaken waarvan de hoofdtaak er (nog) is. */
export function topLevel(items: NoteItem[]): NoteItem[] {
  if (!items.some((i) => i.parentId)) return items;
  const ids = new Set(items.map((i) => i.id));
  return items.filter((i) => !i.parentId || !ids.has(i.parentId));
}

/** Hoofdtaak → subtaken (in de volgorde waarin ze gemaakt zijn). */
export function subtasksByParent(items: NoteItem[]): Map<string, NoteItem[]> {
  const ids = new Set(items.map((i) => i.id));
  const out = new Map<string, NoteItem[]>();
  for (const i of items) {
    if (!i.parentId || !ids.has(i.parentId)) continue;
    const list = out.get(i.parentId) ?? [];
    list.push(i);
    out.set(i.parentId, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return out;
}

/**
 * Labels uit snel toevoegen: "Offerte nakijken #klant #urgent" geeft de titel "Offerte nakijken" en de labels "klant"
 * en "urgent". Alleen #woord met letters, cijfers, - of _; zonder titel erbij blijft de tekst zoals hij is.
 */
export function parseQuickLabels(text: string): { title: string; labels: string[] } {
  const labels: string[] = [];
  const title = text
    .replace(/(^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{0,39})(?=\s|$)/gu, (_m, _pre, name: string) => {
      if (!labels.some((l) => l.toLowerCase() === name.toLowerCase())) labels.push(name);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return title ? { title, labels } : { title: text.trim(), labels: [] };
}

const WEEKDAYS: Record<string, number> = {
  zo: 0, zondag: 0, ma: 1, maandag: 1, di: 2, dinsdag: 2, wo: 3, woensdag: 3, do: 4, donderdag: 4, vr: 5, vrijdag: 5, za: 6, zaterdag: 6,
};

const MONTH_NUMBERS: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mrt: 3, maart: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6, jul: 7, juli: 7,
  aug: 8, augustus: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12,
};

/** Dag en maand als datum: dit jaar, of volgend jaar als hij al geweest is. Bestaat de dag niet (31-2), dan null. */
function dayOfMonth(today: string, d: number, mo: number, year?: number): string | null {
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  let y = year ?? Number(today.slice(0, 4));
  let day = `${y}-${pad(mo)}-${pad(d)}`;
  if (!year && day < today) day = `${++y}-${pad(mo)}-${pad(d)}`;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate() ? day : null;
}

/**
 * Snel invoeren zoals in TickTick: "Bellen met Box morgen" geeft de titel "Bellen met Box" en de datum van morgen.
 * Dit is de ene gedeelde ontleding voor alle ingangen (Mijn werk, Notities, Snel vastleggen, Ctrl+K, de API).
 * Herkent vandaag, morgen, overmorgen, volgende week, een weekdag, 3-12 of 3/12, en een dag met maandnaam ("12 dec",
 * "3 januari", "op 3 jan", ook met jaar). Een weekdag voluit ("vrijdag", ook "op vrijdag"); kort ("vr") alleen na
 * "op", want "do", "ma" en "za" zijn ook gewone woorden ("to do", "bel ma"). Een datum zonder jaar die dit jaar al
 * geweest is, valt volgend jaar. Prioriteit: !hoog, !middel, !laag (ook !h/!m/!l, !1/!2/!3) en !! (hoog).
 */
export function parseQuickAdd(text: string, today: string, opts: { dates?: boolean } = {}): { title: string; day: string | null; priority?: Priority } {
  // Prioriteit: !hoog, !middel, !laag (of !h, !m, !l, of !1, !2, !3 met 1 = hoog); !! (of !!!) is hoog.
  let priority: Priority | undefined;
  const pm = text.match(/(^|\s)(?:!(hoog|h|1|middel|m|2|laag|l|3)|!!!?)(?=\s|$)/i);
  if (pm) {
    const k = (pm[2] ?? "hoog").toLowerCase();
    priority = k === "hoog" || k === "h" || k === "1" ? 3 : k === "middel" || k === "m" || k === "2" ? 2 : 1;
    const rest = (text.slice(0, pm.index) + text.slice(pm.index! + pm[0].length)).replace(/\s+/g, " ").trim();
    if (rest) text = rest;
    else priority = undefined;
  }
  if (opts.dates === false) return { title: text.trim(), day: null, ...(priority ? { priority } : {}) };
  const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
  const rules: [RegExp, (m: RegExpMatchArray) => string | null][] = [
    [/(^|\s)vandaag(?=\s|$)/i, () => today],
    [/(^|\s)overmorgen(?=\s|$)/i, () => addDays(today, 2)],
    [/(^|\s)morgen(?=\s|$)/i, () => addDays(today, 1)],
    [/(^|\s)volgende week(?=\s|$)/i, () => addDays(today, ((8 - weekdayOf(today)) % 7) || 7)],
    [
      /(^|\s)(?:op\s+)?(zondag|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag)(?=\s|$)|(^|\s)op\s+(zo|ma|di|wo|do|vr|za)(?=\s|$)/i,
      (m) => {
        const target = WEEKDAYS[(m[2] ?? m[4]).toLowerCase()];
        return addDays(today, ((target - weekdayOf(today) + 7) % 7) || 7);
      },
    ],
    [
      /(^|\s)(?:op\s+)?(\d{1,2})\s+(jan(?:uari)?|feb(?:ruari)?|mrt|maart|apr(?:il)?|mei|juni?|juli?|aug(?:ustus)?|sep(?:t(?:ember)?)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:\s+(20\d{2}))?(?=\s|$)/i,
      (m) => dayOfMonth(today, Number(m[2]), MONTH_NUMBERS[m[3].toLowerCase()], m[4] ? Number(m[4]) : undefined),
    ],
    // Bestaat die dag (31-2, 31-4, 29-2 in een gewoon jaar)? Anders is het geen datum.
    [/(^|\s)(\d{1,2})[-/](\d{1,2})(?=\s|$)/, (m) => dayOfMonth(today, Number(m[2]), Number(m[3]))],
  ];
  for (const [re, toDay] of rules) {
    const m = text.match(re);
    if (!m) continue;
    const day = toDay(m);
    if (!day) continue;
    const title = (text.slice(0, m.index) + text.slice(m.index! + m[0].length)).replace(/\s+/g, " ").trim();
    if (title) return { title, day, ...(priority ? { priority } : {}) };
  }
  return { title: text.trim(), day: null, ...(priority ? { priority } : {}) };
}

/** Wat de ontleding herkende, voor de API en meldingen: de dag en de prioriteit op naam ("hoog", "middel", "laag"). */
export function recognizedOf(parsed: { day: string | null; priority?: Priority }): { day: string | null; priority: "hoog" | "middel" | "laag" | null } {
  return { day: parsed.day, priority: parsed.priority ? (PRIORITY_NAMES[parsed.priority].toLowerCase() as "hoog" | "middel" | "laag") : null };
}

/**
 * Wat er per soort lijst anders is. Notitielijsten zijn om te schrijven en terug te vinden; takenlijsten om af te
 * werken. Eén plek, zodat lijst, snel toevoegen, sorteren en het menu hetzelfde beslissen.
 */
export const KIND_BEHAVIOUR: Record<ItemKind, { sort: "updated" | "due"; quickAddOpens: boolean; placeholder: string; empty: string }> = {
  // Een notitie schrijf je meteen uit: na toevoegen staat de cursor in de tekst.
  note: { sort: "updated", quickAddOpens: true, placeholder: "Notitie toevoegen", empty: "Nog geen notities. Typ hierboven een titel, of druk op N." },
  // Taken zet je er snel achter elkaar in: na Enter blijf je in het invoerveld.
  task: { sort: "due", quickAddOpens: false, placeholder: `Taak toevoegen, bv. "Box bellen morgen !hoog"`, empty: `Nog geen taken. Typ hierboven bijvoorbeeld "Box bellen morgen".` },
};

/** Snelle keuzes voor een herinnering, uitgaand van de deadline (zoals in TickTick). */
export function reminderPresets(due: string | null, today: string): { label: string; value: string }[] {
  const day = dueDay(due);
  const time = due && due.length === 16 ? due.slice(11) : null;
  const out: { label: string; value: string }[] = [];
  if (day && time) {
    out.push({ label: `Op het moment zelf (${time})`, value: `${day}T${time}` });
    const [h, m] = time.split(":").map(Number);
    const before = h * 60 + m - 60;
    if (before >= 0) out.push({ label: "1 uur van tevoren", value: `${day}T${String(Math.floor(before / 60)).padStart(2, "0")}:${String(before % 60).padStart(2, "0")}` });
  } else if (day) out.push({ label: `Op de dag zelf (${REMINDER_DEFAULT_TIME})`, value: `${day}T${REMINDER_DEFAULT_TIME}` });
  if (day) out.push({ label: `1 dag van tevoren (${REMINDER_DEFAULT_TIME})`, value: `${addDays(day, -1)}T${REMINDER_DEFAULT_TIME}` });
  if (!day || day > addDays(today, 1)) out.push({ label: `Morgen (${REMINDER_DEFAULT_TIME})`, value: `${addDays(today, 1)}T${REMINDER_DEFAULT_TIME}` });
  return out.filter((o, i) => o.value.slice(0, 10) >= today && out.findIndex((x) => x.value === o.value) === i);
}

const DAY_NAMES = ["zo", "ma", "di", "wo", "do", "vr", "za"];
const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

/** Vaste Nederlandse notatie, onafhankelijk van tijdzone en versie van de browser. */
export function shortDay(day: string): string {
  return `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}

/** "Vandaag", "Morgen", "Gisteren", anders "wo 3 dec" (met jaar als het een ander jaar is). */
export function dayLabel(day: string, today: string): string {
  if (day === today) return "Vandaag";
  if (day === addDays(today, 1)) return "Morgen";
  if (day === addDays(today, -1)) return "Gisteren";
  const d = new Date(`${day}T12:00:00Z`);
  const year = day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`;
  return `${DAY_NAMES[d.getUTCDay()]} ${shortDay(day)}${year}`;
}

/** Kolommen voor het bord van één takenlijst (of een slimme lijst): op deadline. */
export function dueColumns(items: NoteItem[], today: string): { key: string; label: string; items: NoteItem[] }[] {
  const cols = [
    { key: "overdue", label: "Te laat", items: [] as NoteItem[] },
    { key: "today", label: "Vandaag", items: [] as NoteItem[] },
    { key: "week", label: "Deze week", items: [] as NoteItem[] },
    { key: "later", label: "Later", items: [] as NoteItem[] },
    { key: "none", label: "Geen datum", items: [] as NoteItem[] },
    { key: "done", label: "Klaar", items: [] as NoteItem[] },
  ];
  for (const i of items) {
    if (i.kind === "task" && i.done) cols[5].items.push(i);
    else {
      const state = dueState(i.due, today);
      cols[state === null ? 4 : { overdue: 0, today: 1, week: 2, later: 3 }[state]].items.push(i);
    }
  }
  return cols.filter((c) => c.items.length || c.key === "today" || c.key === "none");
}

// ---------------------------------------------------------------------------------------------
// Herhalende taken
// ---------------------------------------------------------------------------------------------

export const REPEAT_PROPERTY_NAME = "Herhalen";
export const noteRepeatProperty = (schema: DbSchema) => byName(schema, REPEAT_PROPERTY_NAME, "text");

export type RepeatFreq = "daily" | "weekly" | "monthly" | "yearly";
export interface Repeat {
  freq: RepeatFreq;
  interval: number;
  /** Alleen wekelijks: weekdagen, 0 = zondag … 6 = zaterdag. */
  days?: number[];
  /** Volgende keer rekenen vanaf het afvinken in plaats van vanaf de deadline. */
  fromDone?: boolean;
  /**
   * Alleen maandelijks en jaarlijks: de dag van de maand waarop hij hoort te vallen (BYMONTHDAY). Zo blijft "elke maand
   * op de 31e" op de 31e, ook nadat hij in februari op de 28e viel. Homebase zet hem bij het afvinken.
   */
  monthDay?: number;
}

const RRULE_DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const FREQS: Record<string, RepeatFreq> = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" };

const monthBased = (r: Repeat) => r.freq === "monthly" || r.freq === "yearly";

/** Als tekst in het veld Herhalen, zoals een RRULE: "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TH" (met ;FROM=DONE). */
export function formatRepeat(r: Repeat): string {
  const parts = [`FREQ=${r.freq.toUpperCase()}`, `INTERVAL=${Math.max(1, Math.round(r.interval))}`];
  if (r.freq === "weekly" && r.days?.length) parts.push(`BYDAY=${[...new Set(r.days)].sort().map((d) => RRULE_DAYS[d]).join(",")}`);
  if (monthBased(r) && !r.fromDone && r.monthDay) parts.push(`BYMONTHDAY=${r.monthDay}`);
  if (r.fromDone) parts.push("FROM=DONE");
  return parts.join(";");
}

export function parseRepeat(text: unknown): Repeat | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const kv = Object.fromEntries(text.toUpperCase().replace(/^RRULE:/, "").split(";").map((p) => p.split("=").map((x) => x.trim())));
  const freq = FREQS[kv.FREQ ?? ""];
  if (!freq) return null;
  const interval = Math.min(365, Math.max(1, Number(kv.INTERVAL) || 1));
  const days = kv.BYDAY ? kv.BYDAY.split(",").map((d: string) => RRULE_DAYS.indexOf(d)).filter((d: number) => d >= 0) : undefined;
  const monthDay = Number(kv.BYMONTHDAY);
  const fromDone = kv.FROM === "DONE";
  return {
    freq,
    interval,
    ...(freq === "weekly" && days?.length ? { days } : {}),
    ...((freq === "monthly" || freq === "yearly") && !fromDone && Number.isInteger(monthDay) && monthDay >= 1 && monthDay <= 31 ? { monthDay } : {}),
    ...(fromDone ? { fromDone: true } : {}),
  };
}

/** Dezelfde herhaling, los van het onthouden ankerpunt (om een snelle keuze als gekozen te tonen). */
export const sameRepeat = (a: Repeat | null, b: Repeat | null) =>
  a === b || (a !== null && b !== null && formatRepeat({ ...a, monthDay: undefined }) === formatRepeat({ ...b, monthDay: undefined }));

const lastDayOfMonth = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/**
 * Op welke dag van de maand een maandelijkse of jaarlijkse herhaling valt. Vanaf afvinken: de dag van afvinken. Anders
 * het onthouden ankerpunt, zolang de deadline daarbij past (dezelfde dag, of de laatste dag van een kortere maand);
 * heb je de deadline zelf verzet, dan telt de nieuwe dag.
 */
export function repeatAnchor(due: string | null, rule: Repeat, today: string): number {
  if (rule.fromDone || !due) return Number(today.slice(8, 10));
  const day = dueDay(due)!;
  const d = Number(day.slice(8, 10));
  const m = rule.monthDay;
  if (m && (m === d || (m > d && d === lastDayOfMonth(day)))) return m;
  return d;
}

/** De regel met het ankerpunt erin (maandelijks en jaarlijks), om bij het afvinken te bewaren. */
export function anchoredRepeat(due: string | null, rule: Repeat, today: string): Repeat {
  if (!monthBased(rule) || rule.fromDone || !due) return rule;
  const monthDay = repeatAnchor(due, rule, today);
  return monthDay === rule.monthDay ? rule : { ...rule, monthDay };
}

const weekdayOfDay = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
function addMonthsClamped(day: string, months: number, dayOfMonth: number): string {
  const [y, m] = day.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(dayOfMonth, last)).padStart(2, "0")}`;
}

/**
 * De volgende deadline na afvinken. Vanaf de deadline (of, met fromDone, vanaf de dag van afvinken); de tijd blijft.
 * Is de volgende keer al voorbij (lang niet afgevinkt), dan schuift hij door tot vandaag of later.
 */
export function nextDue(due: string | null, rule: Repeat, today: string): string {
  const time = due && due.length === 16 ? due.slice(10) : "";
  const start = rule.fromDone || !due ? today : dueDay(due)!;
  const anchorDay = repeatAnchor(due, rule, today);
  const step = (from: string): string => {
    switch (rule.freq) {
      case "daily":
        return addDays(from, rule.interval);
      case "weekly": {
        const days = rule.days?.length ? [...rule.days].sort() : null;
        if (!days) return addDays(from, 7 * rule.interval);
        const wd = weekdayOfDay(from);
        // Eerst later in dezelfde week (week begint op maandag), anders de eerste dag over `interval` weken.
        const mondayBased = (d: number) => (d + 6) % 7;
        const later = days.map(mondayBased).filter((d) => d > mondayBased(wd)).sort((a, b) => a - b)[0];
        if (later !== undefined) return addDays(from, later - mondayBased(wd));
        const weekStart = addDays(from, -mondayBased(wd));
        return addDays(weekStart, 7 * rule.interval + Math.min(...days.map(mondayBased)));
      }
      case "monthly":
        return addMonthsClamped(from, rule.interval, anchorDay);
      case "yearly":
        return addMonthsClamped(from, 12 * rule.interval, anchorDay);
    }
  };
  let next = step(start);
  for (let i = 0; next < today && i < 1000; i++) next = step(next);
  return next + time;
}

const DAY_SHORT = ["zo", "ma", "di", "wo", "do", "vr", "za"];
const joinNl = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} en ${xs[xs.length - 1]}`);

/** "Elke dag", "Elke werkdag", "Elke week op ma en do", "Elke 2 weken", "Elke maand op de 15e", "Elk jaar op 3 dec". */
export function repeatLabel(rule: Repeat | null, due: string | null): string {
  if (!rule) return "";
  const n = rule.interval;
  const day = dueDay(due);
  let label: string;
  switch (rule.freq) {
    case "daily":
      label = n === 1 ? "Elke dag" : `Elke ${n} dagen`;
      break;
    case "weekly": {
      const days = rule.days ?? [];
      const workdays = days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));
      if (workdays && n === 1) label = "Elke werkdag";
      else label = `${n === 1 ? "Elke week" : `Elke ${n} weken`}${days.length ? ` op ${joinNl([...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_SHORT[d]))}` : ""}`;
      break;
    }
    // Vanaf afvinken hangt de dag af van wanneer je afvinkt; anders het ankerpunt (de 31e, ook als hij nu op de 28e staat).
    case "monthly":
      label = `${n === 1 ? "Elke maand" : `Elke ${n} maanden`}${day && !rule.fromDone ? ` op de ${repeatAnchor(day, rule, day)}e` : ""}`;
      break;
    case "yearly":
      label = n === 1 ? t("notities.elkJaar") : t("notities.elkeJaren", { aantal: n });
      if (day && !rule.fromDone) {
        label = t("notities.jaarlijksOp", { ritme: label, dag: repeatAnchor(day, rule, day), maand: MONTHS[Number(day.slice(5, 7)) - 1] });
      }
      break;
  }
  return rule.fromDone ? `${label} (na afvinken)` : label;
}

/** Snelle keuzes, uitgaand van de deadline (of vandaag). */
export function repeatPresets(due: string | null, today: string): { label: string; rule: Repeat }[] {
  const day = dueDay(due) ?? today;
  const wd = weekdayOfDay(day);
  const presets: Repeat[] = [
    { freq: "daily", interval: 1 },
    { freq: "weekly", interval: 1, days: [1, 2, 3, 4, 5] },
    { freq: "weekly", interval: 1, days: [wd] },
    { freq: "monthly", interval: 1 },
    { freq: "yearly", interval: 1 },
  ];
  return presets.map((rule) => ({ label: repeatLabel(rule, day), rule }));
}

const WEEKDAY_WORDS: Record<string, number> = {
  zondag: 0, maandag: 1, dinsdag: 2, woensdag: 3, donderdag: 4, vrijdag: 5, zaterdag: 6, zo: 0, ma: 1, di: 2, wo: 3, do: 4, vr: 5, za: 6,
};

/**
 * Herhaling uit snel toevoegen: "elke dag", "dagelijks", "elke werkdag", "elke week", "wekelijks", "elke maandag",
 * "elke 2 weken", "elke maand", "maandelijks", "elk jaar", "jaarlijks". Geeft ook de eerste deadline.
 */
export function parseQuickRepeat(text: string, today: string): { title: string; rule: Repeat; day: string } | null {
  const rules: [RegExp, (m: RegExpMatchArray) => { rule: Repeat; day: string }][] = [
    [/(^|\s)(elke dag|dagelijks)(?=\s|$)/i, () => ({ rule: { freq: "daily", interval: 1 }, day: today })],
    [/(^|\s)elke werkdag(?=\s|$)/i, () => {
      const rule: Repeat = { freq: "weekly", interval: 1, days: [1, 2, 3, 4, 5] };
      const wd = weekdayOfDay(today);
      return { rule, day: wd >= 1 && wd <= 5 ? today : nextDue(today, rule, today) };
    }],
    [/(^|\s)elke (\d{1,2}) (dagen|weken|maanden)(?=\s|$)/i, (m) => {
      const freq: RepeatFreq = m[3].toLowerCase() === "dagen" ? "daily" : m[3].toLowerCase() === "weken" ? "weekly" : "monthly";
      return { rule: { freq, interval: Math.max(1, Number(m[2])) }, day: today };
    }],
    [/(^|\s)elke (zondag|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zo|ma|di|wo|do|vr|za)(?=\s|$)/i, (m) => {
      const d = WEEKDAY_WORDS[m[2].toLowerCase()];
      const diff = (d - weekdayOfDay(today) + 7) % 7;
      return { rule: { freq: "weekly", interval: 1, days: [d] }, day: addDays(today, diff) };
    }],
    [/(^|\s)(elke week|wekelijks)(?=\s|$)/i, () => ({ rule: { freq: "weekly", interval: 1 }, day: today })],
    [/(^|\s)(elke maand|maandelijks)(?=\s|$)/i, () => ({ rule: { freq: "monthly", interval: 1 }, day: today })],
    [/(^|\s)(elk jaar|jaarlijks)(?=\s|$)/i, () => ({ rule: { freq: "yearly", interval: 1 }, day: today })],
  ];
  for (const [re, make] of rules) {
    const m = text.match(re);
    if (!m) continue;
    const title = (text.slice(0, m.index) + text.slice(m.index! + m[0].length)).replace(/\s+/g, " ").trim();
    if (!title) return null;
    return { title, ...make(m) };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Volgorde van lijsten en mappen (1.51): slepen in de zijbalk, Omhoog/Omlaag in het lijstmenu, en manage_note_lists.
// ---------------------------------------------------------------------------------------------

/** Waar een lijst of map naartoe gaat: vóór of na een andere, of (alleen een lijst) onderaan in een map. */
export type ListMove = { before: string } | { after: string } | { intoFolder: string };

/**
 * Een lijst verplaatsen. Vóór of na een andere lijst: dan komt hij ook in de map van die lijst (of erbuiten). Onderaan
 * een map: na de laatste lijst van die map. De volgorde in de zijbalk is gewoon de volgorde van de opties.
 */
export function moveListOption(options: Option[], id: string, to: ListMove): Option[] {
  const moving = options.find((o) => o.id === id);
  if (!moving) return options;
  const rest = options.filter((o) => o.id !== id);
  if ("intoFolder" in to) {
    const last = rest.map((o) => o.folder).lastIndexOf(to.intoFolder);
    const at = last === -1 ? rest.length : last + 1;
    return [...rest.slice(0, at), { ...moving, folder: to.intoFolder }, ...rest.slice(at)];
  }
  const targetId = "before" in to ? to.before : to.after;
  const idx = rest.findIndex((o) => o.id === targetId);
  if (idx === -1) return options;
  const target = rest[idx]!;
  const { folder: _old, ...plain } = moving;
  const placed: Option = target.folder ? { ...plain, folder: target.folder } : plain;
  const at = "before" in to ? idx : idx + 1;
  return [...rest.slice(0, at), placed, ...rest.slice(at)];
}

/** Een map verplaatsen, vóór of na een andere map. */
export function moveFolder<F extends { id: string }>(folders: F[], id: string, to: { before: string } | { after: string }): F[] {
  const moving = folders.find((f) => f.id === id);
  if (!moving) return folders;
  const rest = folders.filter((f) => f.id !== id);
  const targetId = "before" in to ? to.before : to.after;
  const idx = rest.findIndex((f) => f.id === targetId);
  if (idx === -1) return folders;
  const at = "before" in to ? idx : idx + 1;
  return [...rest.slice(0, at), moving, ...rest.slice(at)];
}

/**
 * Omhoog of omlaag in de zijbalk (voor het toetsenbord en de telefoon, waar slepen niet gaat): een plek op binnen
 * dezelfde groep (zonder map, of dezelfde map). Bovenaan of onderaan blijft hij staan.
 */
export function stepListOption(options: Option[], id: string, dir: -1 | 1, folderIds?: string[]): Option[] {
  const moving = options.find((o) => o.id === id);
  if (!moving) return options;
  // Een lijst in een map die niet meer bestaat, staat in de zijbalk tussen de lijsten zonder map.
  const groupOf = (o: Option) => (o.folder && (!folderIds || folderIds.includes(o.folder)) ? o.folder : "");
  const group = options.filter((o) => groupOf(o) === groupOf(moving));
  const neighbour = group[group.findIndex((o) => o.id === id) + dir];
  if (!neighbour) return options;
  // Alleen de plek verandert, de map niet (ook niet als de buurman in een map staat die niet meer bestaat).
  const rest = options.filter((o) => o.id !== id);
  const at = rest.findIndex((o) => o.id === neighbour.id) + (dir < 0 ? 0 : 1);
  return [...rest.slice(0, at), moving, ...rest.slice(at)];
}
