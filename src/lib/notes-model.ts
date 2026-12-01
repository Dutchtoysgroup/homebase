/**
 * Notities en taken op één scherm, zoals TickTick (zonder afhankelijkheden van de server, dus ook in de browser).
 *
 * Twee bronnen:
 * - je notitiedatabase: lijsten zijn de opties van een keuzeveld, met type (notitie of taak), kleur, map en weergave;
 *   taken krijgen de velden "Deadline" en "Klaar" (gemaakt zodra ze nodig zijn), vastzetten het vinkje "Vastgezet";
 * - je persoonlijke To Do: één takenlijst, met de bestaande status en datum.
 * Teamtaken (borden) komen hier (nog) niet.
 */
import {
  addDays,
  dayOf,
  firstOfType,
  noteListProperty,
  notePinProperty,
  statusGroupOf,
  type DateValue,
  type DbSchema,
  type Option,
  type Property,
  type Row,
  type View,
} from "./db-model";

export const DUE_PROPERTY_NAME = "Deadline";
export const DONE_PROPERTY_NAME = "Klaar";
export const PRIORITY_PROPERTY_NAME = "Prioriteit";
export const REMINDER_PROPERTY_NAME = "Herinnering";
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

export type ItemKind = "note" | "task";
export type ItemSource = "notes" | "todo";
export type ListView = "list" | "board" | "calendar";
export type SmartKey = "all" | "today" | "week" | "inbox" | "pinned" | "done";
export const SMART_LISTS: { key: SmartKey; label: string }[] = [
  { key: "all", label: "Alles" },
  { key: "today", label: "Vandaag" },
  { key: "week", label: "Volgende 7 dagen" },
  { key: "inbox", label: "Postvak In" },
  { key: "pinned", label: "Vastgezet" },
  { key: "done", label: "Voltooid" },
];

export interface NoteItem {
  id: string;
  title: string;
  source: ItemSource;
  /** Optie-id van de lijst (notities), TODO_LIST (To Do) of null (Postvak In). */
  listId: string | null;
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
}

const byName = (schema: DbSchema, name: string, type: Property["type"]) =>
  schema.properties.find((p) => p.type === type && p.name.trim().toLowerCase() === name.toLowerCase()) ?? null;
export const noteDueProperty = (schema: DbSchema) => byName(schema, DUE_PROPERTY_NAME, "date");
export const noteDoneProperty = (schema: DbSchema) => byName(schema, DONE_PROPERTY_NAME, "checkbox");
export const notePriorityProperty = (schema: DbSchema) => byName(schema, PRIORITY_PROPERTY_NAME, "select");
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
  const rem = noteReminderProperty(schema);
  const options = listProp?.options ?? [];
  return rows.map((r) => {
    const raw = listProp ? ((r.props[listProp.id] as string | null | undefined) ?? null) : null;
    const opt = options.find((o) => o.id === raw);
    const dueValue = due ? ((r.props[due.id] as DateValue | null | undefined) ?? null) : null;
    const isDone = Boolean(done && r.props[done.id] === true);
    return {
      id: r.id,
      title: r.title,
      source: "notes",
      listId: opt ? opt.id : null,
      // Zonder lijst: een taak als hij een deadline heeft of is afgevinkt.
      kind: opt ? listKind(opt) : dueValue || isDone ? "task" : "note",
      due: dueValue?.start ?? null,
      done: isDone,
      pinned: Boolean(pin && r.props[pin.id] === true),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      tag: null,
      priority: priorityOf(prio, r.props[prio?.id ?? ""]),
      reminder: rem ? ((r.props[rem.id] as DateValue | null | undefined)?.start ?? null) : null,
    };
  });
}

export function todoItems(schema: DbSchema, rows: Row[]): NoteItem[] {
  const status = firstOfType(schema, "status");
  const list = schema.properties.find((p) => p.type === "select" && p.name.trim().toLowerCase() !== PRIORITY_PROPERTY_NAME.toLowerCase());
  const prio = notePriorityProperty(schema);
  const rem = noteReminderProperty(schema);
  const date = schema.properties.find((p) => p.type === "date" && p.name.trim().toLowerCase() !== REMINDER_PROPERTY_NAME.toLowerCase());
  return rows.map((r) => {
    const opt = list?.options?.find((o) => o.id === r.props[list.id]);
    return {
      id: r.id,
      title: r.title,
      source: "todo",
      listId: TODO_LIST,
      kind: "task",
      due: date ? ((r.props[date.id] as DateValue | null | undefined)?.start ?? null) : null,
      done: status ? statusGroupOf(status, r.props[status.id] ?? null) === "done" : false,
      pinned: false,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      tag: opt ? { name: opt.name, color: opt.color } : null,
      priority: priorityOf(prio, r.props[prio?.id ?? ""]),
      reminder: rem ? ((r.props[rem.id] as DateValue | null | undefined)?.start ?? null) : null,
    };
  });
}

export const dueDay = (due: string | null) => (due ? dayOf({ start: due }) : null);

/** Hoe dringend: te laat, vandaag, deze week, later. */
export function dueState(due: string | null, today: string): "overdue" | "today" | "week" | "later" | null {
  const d = dueDay(due);
  if (!d) return null;
  if (d < today) return "overdue";
  if (d === today) return "today";
  if (d <= addDays(today, 6)) return "week";
  return "later";
}

/** Wat er in een lijst staat. `key` is een slimme lijst, "list:<id>", "folder:<id>" of TODO_LIST. */
export function filterItems(items: NoteItem[], key: string, today: string, folderLists: (folderId: string) => string[] = () => []): NoteItem[] {
  const open = (i: NoteItem) => !(i.kind === "task" && i.done);
  switch (key) {
    case "all":
      return items.filter(open);
    case "today":
      return items.filter((i) => open(i) && i.due !== null && dueDay(i.due)! <= today);
    case "week":
      return items.filter((i) => open(i) && i.due !== null && dueDay(i.due)! <= addDays(today, 6));
    case "inbox":
      return items.filter((i) => open(i) && i.source === "notes" && i.listId === null);
    case "pinned":
      return items.filter((i) => i.pinned && open(i));
    case "done":
      return items.filter((i) => i.kind === "task" && i.done);
    case TODO_LIST:
      return items.filter((i) => i.source === "todo");
  }
  if (key.startsWith("list:")) return items.filter((i) => i.listId === key.slice(5));
  if (key.startsWith("folder:")) {
    const lists = new Set(folderLists(key.slice(7)));
    return items.filter((i) => i.listId !== null && lists.has(i.listId) && open(i));
  }
  return items.filter(open);
}

const WEEKDAYS: Record<string, number> = {
  zo: 0, zondag: 0, ma: 1, maandag: 1, di: 2, dinsdag: 2, wo: 3, woensdag: 3, do: 4, donderdag: 4, vr: 5, vrijdag: 5, za: 6, zaterdag: 6,
};

/**
 * Snel invoeren zoals in TickTick: "Bellen met Box morgen" geeft de titel "Bellen met Box" en de datum van morgen.
 * Herkent vandaag, morgen, overmorgen, volgende week, een weekdag (ma–zo, voluit of kort) en 3-12 of 3/12.
 */
export function parseQuickAdd(text: string, today: string, opts: { dates?: boolean } = {}): { title: string; day: string | null; priority?: Priority } {
  // Prioriteit: !hoog, !middel, !laag (of !h, !m, !l, of !1, !2, !3 met 1 = hoog).
  let priority: Priority | undefined;
  const pm = text.match(/(^|\s)!(hoog|h|1|middel|m|2|laag|l|3)(?=\s|$)/i);
  if (pm) {
    const k = pm[2].toLowerCase();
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
      /(^|\s)(zondag|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zo|ma|di|wo|do|vr|za)(?=\s|$)/i,
      (m) => {
        const target = WEEKDAYS[m[2].toLowerCase()];
        return addDays(today, ((target - weekdayOf(today) + 7) % 7) || 7);
      },
    ],
    [
      /(^|\s)(\d{1,2})[-/](\d{1,2})(?=\s|$)/,
      (m) => {
        const d = Number(m[2]);
        const mo = Number(m[3]);
        if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
        let y = Number(today.slice(0, 4));
        const pad = (n: number) => String(n).padStart(2, "0");
        let day = `${y}-${pad(mo)}-${pad(d)}`;
        if (day < today) day = `${++y}-${pad(mo)}-${pad(d)}`;
        return day;
      },
    ],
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

/** "Vandaag", "Morgen", "Gisteren", anders "wo 3 dec" (met jaar als het een ander jaar is). */
export function dayLabel(day: string, today: string): string {
  if (day === today) return "Vandaag";
  if (day === addDays(today, 1)) return "Morgen";
  if (day === addDays(today, -1)) return "Gisteren";
  const d = new Date(`${day}T12:00:00Z`);
  const year = day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`;
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}`;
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
