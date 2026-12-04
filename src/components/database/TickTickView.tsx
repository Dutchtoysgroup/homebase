"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import {
  ArrowDownUp,
  Bell,
  Repeat as RepeatIcon,
  Columns3,
  Flag,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheckBig,
  ExternalLink,
  Folder,
  Inbox,
  Layers,
  List as ListIcon,
  Maximize2,
  MoreHorizontal,
  NotebookText,
  PanelLeft,
  Pin,
  Plus,
  Search,
  Settings2,
  Users,
  SquareCheckBig,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { addDays, dayKey, firstOfType, newId, noteListProperty, notePinProperty, PIN_PROPERTY_NAME, type DbSchema, type Option, type Property, type Props, type Row, type View } from "@/lib/db-model";
import {
  dayLabel,
  DONE_PROPERTY_NAME,
  dueColumns,
  dueDay,
  DUE_PROPERTY_NAME,
  filterItems,
  listKind,
  noteDoneProperty,
  noteDueProperty,
  notePriorityProperty,
  noteReminderProperty,
  notesItems,
  parseQuickAdd,
  priorityOptions,
  priorityValue,
  PRIORITY_NAMES,
  PRIORITY_PROPERTY_NAME,
  REMINDER_PROPERTY_NAME,
  REPEAT_PROPERTY_NAME,
  formatRepeat,
  noteRepeatProperty,
  parseQuickRepeat,
  repeatLabel,
  type Priority,
  type Repeat,
  SMART_LISTS,
  ASSIGNED_LIST,
  CALENDAR_LIST,
  statusDueProperty as statusDue,
  TODO_LIST,
  todoItems,
  KIND_BEHAVIOUR,
  type ItemKind,
  type ListView,
  type NoteItem,
  type SmartKey,
} from "@/lib/notes-model";
import { extractText } from "@/lib/yjs-text";
import { completeNoteTask, openNote, undoCompleteNoteTask, updateAssignedTask } from "@/app/actions";
import { playSound, setSoundsEnabled, soundsEnabled, unlockAudio } from "@/lib/sounds";
import { setFocusTaskAction, startFocusAction } from "@/app/focus-actions";
import { isRunning } from "@/lib/focus-model";
import { runFocus, useFocusState } from "@/components/focus/focus-store";
import { EditorLoader } from "@/components/editor/EditorLoader";
import { EditorSkeleton } from "@/components/Skeletons";
import { showToast } from "@/components/Toast";
import { Popover } from "./Popover";
import type { DatabaseApi } from "./useDatabase";
import { CheckButton, DRAG, DueLabel, FolderMenu, ListMenu, NewFolderButton, NotesBoard, NotesCalendar, NoteTitle, PriorityMenu, QuickAdd, ReminderMenu, reminderLabel, RepeatMenu } from "./notes-parts";
import { NoteMenu } from "./notes-menu";

/**
 * Notities en taken in de stijl van TickTick: snel en simpel. Drie vormen van één onderdeel:
 * - "full": het scherm Notities (/notities), over de hele hoogte, met je persoonlijke To Do erbij, sneltoetsen en de
 *   notitie in de URL;
 * - "page": de weergave TickTick op de pagina van de database;
 * - "widget": als blok op een andere pagina (bijvoorbeeld je werkplek).
 *
 * Links slimme lijsten (Vandaag, Volgende 7 dagen, …), mappen en lijsten (notitie- of takenlijsten, met kleur); in het
 * midden de lijst, het bord of de kalender; rechts de notitie of taak in de editor. Snel omdat filteren in de browser
 * gebeurt, geopende notities bewaard blijven (en de buren alvast worden opgehaald) en wat je typt direct in de lijst
 * staat.
 */

export type NotesMode = "full" | "page" | "widget";
type Sort = "updated" | "created" | "title" | "due" | "priority";
type CachedNote = { state: string | null; editable: boolean };

const SORT_LABELS: Record<Sort, string> = { updated: "Laatst bewerkt", created: "Laatst gemaakt", title: "Naam (A–Z)", due: "Deadline", priority: "Prioriteit" };
const SORT_ORDER: Sort[] = ["updated", "due", "priority", "created", "title"];
const VIEW_LABELS: Record<ListView, string> = { list: "Lijst", board: "Kolommen", calendar: "Kalender" };
const KEY = (databaseId: string) => `homebase:notities:${databaseId}`;
const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const PREVIEW = 160;
const WIDGET_ROWS = 6;
const PALETTE = ["blue", "green", "orange", "pink", "purple", "yellow", "red", "brown", "gray"] as const;
const SMART_ICONS: Record<SmartKey, typeof Inbox> = { all: Layers, today: CalendarCheck, week: CalendarRange, inbox: Inbox, pinned: Pin, assigned: Users, done: CircleCheckBig };
type Wanted = { name: string; type: Property["type"]; options?: Option[] };
const TASK_FIELDS: Wanted[] = [
  { name: DUE_PROPERTY_NAME, type: "date" },
  { name: DONE_PROPERTY_NAME, type: "checkbox" },
];

/** "23 nov 2026", zoals in TickTick; vandaag als tijd. */
export function noteDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

interface Stored {
  list?: string;
  /** Van vóór 1.30: één sortering voor alles (geldt nu nog voor notitielijsten zonder eigen keuze). */
  sort?: Sort;
  /** Sortering per lijst; zonder keuze sorteren takenlijsten op deadline en notitielijsten op laatst bewerkt. */
  sorts?: Record<string, Sort>;
  selected?: string;
  side?: boolean;
  views?: Record<string, ListView>;
  closed?: string[];
}
function readStored(databaseId: string): Stored {
  try {
    return JSON.parse(localStorage.getItem(KEY(databaseId)) ?? "{}");
  } catch {
    return {};
  }
}

const isTyping = (el: EventTarget | null) => Boolean((el as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable=''], dialog[open]"));

/** Een database met status en datum als extra takenlijst: je To Do of Kalender en taken (alleen op het scherm Notities). */
export interface TodoSource {
  /** TODO_LIST of CALENDAR_LIST. */
  listId: string;
  api: DatabaseApi;
  databaseId: string;
  title: string;
  schema: DbSchema;
  rows: Row[];
  editable: boolean;
  schemaEditable: boolean;
  previews?: Record<string, string>;
}

/** Taken van borden en gedeelde databases waar je bij staat (alleen op het scherm Notities, als dat aan staat). */
export interface AssignedSource {
  show: boolean;
  items: NoteItem[];
  previews?: Record<string, string>;
  reload: () => Promise<void> | void;
  onToggle: (show: boolean) => void;
}

export interface NotesProps {
  mode: NotesMode;
  api: DatabaseApi;
  databaseId: string;
  databaseTitle: string;
  schema: DbSchema;
  view: View;
  rows: Row[];
  editable: boolean;
  schemaEditable: boolean;
  previews?: Record<string, string>;
  sources?: TodoSource[];
  assigned?: AssignedSource;
  /** Alleen "full": de lijst uit de URL (?lijst=today). */
  initialList?: string | null;
  /** Alleen "full": de notitie uit de URL. */
  initialSelected?: string | null;
}

export function TickTickView(props: NotesProps) {
  const { mode, api, databaseId, databaseTitle, schema, view, rows, editable, schemaEditable, previews, initialSelected, initialList } = props;
  const sources = useMemo(() => props.sources ?? [], [props.sources]);
  const assigned = props.assigned;
  const srcOf = (i: NoteItem) => (i.source === "todo" ? sources.find((x) => x.listId === i.listId) : undefined);
  const srcByList = (key: string) => sources.find((x) => x.listId === key);
  const full = mode === "full";
  const router = useRouter();
  const today = dayKey(new Date());
  const listProp = noteListProperty(schema, view);
  const pinProp = notePinProperty(schema);
  const options: Option[] = useMemo(() => listProp?.options ?? [], [listProp]);
  const folders = useMemo(() => listProp?.folders ?? [], [listProp]);
  const fullHref = (noteId?: string) => `/notities?db=${databaseId}${noteId ? `&notitie=${noteId}` : ""}`;

  const [list, setList] = useState<string>(initialList ?? "all");
  const [sorts, setSorts] = useState<Record<string, Sort>>({});
  const [legacySort, setLegacySort] = useState<Sort | null>(null);
  const [views, setViews] = useState<Record<string, ListView>>({});
  const [closed, setClosed] = useState<string[]>(["done-group"]);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelected ?? null);
  const [sideOpen, setSideOpen] = useState(true);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [draft, setDraft] = useState("");
  const [newList, setNewList] = useState<{ kind: ItemKind | null; name: string } | null>(null);
  const newListRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; from: HTMLElement | null } | null>(null);
  const [justDone, setJustDone] = useState<Set<string>>(() => new Set());
  const [dropOver, setDropOver] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [sound, setSound] = useState(true);
  const [note, setNote] = useState<(CachedNote & { id: string }) | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [liveText, setLiveText] = useState<Record<string, string>>({});
  const [liveTime, setLiveTime] = useState<Record<string, string>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const layout = useColumnWidths(rootRef);
  const searchRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const focusEditor = useRef<(() => void) | null>(null);
  const focusOnOpen = useRef<"title" | "body" | null>(null);

  // --- Onthouden (per database, in deze browser) -------------------------------------------------------------
  useEffect(() => {
    const s = readStored(databaseId);
    if (s.list && !initialList) {
      // Van vóór 1.25: "none" heet nu Postvak In, en lijsten hadden geen voorvoegsel.
      const known = /^(list|folder):/.test(s.list) || SMART_LISTS.some((x) => x.key === s.list) || s.list === TODO_LIST || s.list === CALENDAR_LIST;
      setList(s.list === "none" ? "inbox" : known ? s.list : `list:${s.list}`);
    }
    if (s.sort && SORT_ORDER.includes(s.sort)) setLegacySort(s.sort);
    if (s.sorts) setSorts(Object.fromEntries(Object.entries(s.sorts).filter(([, v]) => SORT_ORDER.includes(v))));
    setSound(soundsEnabled());
    if (s.side === false) setSideOpen(false);
    if (s.views) setViews(s.views);
    if (s.closed) setClosed(s.closed);
    if (mode === "page" && s.selected && window.matchMedia("(min-width: 900px)").matches) setSelectedId(s.selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [databaseId, mode]);
  useEffect(() => {
    try {
      localStorage.setItem(KEY(databaseId), JSON.stringify({ list, sort: legacySort ?? undefined, sorts, side: sideOpen, views, closed, selected: selectedId ?? undefined } satisfies Stored));
    } catch {
      /* geen opslag beschikbaar */
    }
  }, [databaseId, list, legacySort, sorts, sideOpen, views, closed, selectedId]);
  const toggleClosed = (key: string) => setClosed((c) => (c.includes(key) ? c.filter((x) => x !== key) : [...c, key]));

  // --- De notitie in de URL (volle scherm) ---------------------------------------------------------------------
  const select = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (!full) return;
      const url = new URL(window.location.href);
      const had = url.searchParams.get("notitie");
      if (id) url.searchParams.set("notitie", id);
      else url.searchParams.delete("notitie");
      if (!had && id) window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [full],
  );
  useEffect(() => {
    if (!full) return;
    const onPop = () => setSelectedId(new URL(window.location.href).searchParams.get("notitie"));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [full]);

  // --- Items uit beide bronnen ---------------------------------------------------------------------------------
  const items = useMemo(
    () => [
      ...notesItems(schema, view, rows),
      ...sources.flatMap((x) => todoItems(x.schema, x.rows, x.listId, x.databaseId)),
      ...(assigned?.show ? assigned.items : []),
    ],
    [schema, view, rows, sources, assigned],
  );
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const apiOf = (i: NoteItem) => srcOf(i)?.api ?? api;
  const editableOf = (i: NoteItem) => (i.source === "todo" ? Boolean(srcOf(i)?.editable) : i.source === "assigned" ? i.editable === true : editable);
  const textOf = useCallback(
    (i: NoteItem) =>
      liveText[i.id] ?? (i.source === "todo" ? sources.find((x) => x.listId === i.listId)?.previews : i.source === "assigned" ? assigned?.previews : previews)?.[i.id] ?? "",
    [liveText, previews, sources, assigned],
  );
  const optionOf = useCallback((i: NoteItem) => (i.source === "notes" ? options.find((o) => o.id === i.listId) : undefined), [options]);
  const folderLists = useCallback((fid: string) => options.filter((o) => o.folder === fid).map((o) => o.id), [options]);

  useEffect(() => {
    if (list === ASSIGNED_LIST && assigned && !assigned.show) setList("all");
  }, [list, assigned]);
  const currentOption = list.startsWith("list:") ? options.find((o) => o.id === list.slice(5)) : undefined;
  const isStatusList = list === TODO_LIST || list === CALENDAR_LIST;
  const isTaskContext = isStatusList || list === ASSIGNED_LIST || list === "today" || list === "week" || (Boolean(currentOption) && listKind(currentOption) === "task");
  const singleList = Boolean(currentOption) || isStatusList || list === ASSIGNED_LIST;
  const listView: ListView = currentOption?.view ?? views[list] ?? "list";
  const contextKind: ItemKind = isTaskContext ? "task" : "note";
  const behaviour = KIND_BEHAVIOUR[contextKind];
  const sort: Sort = sorts[list] ?? (contextKind === "note" ? legacySort : null) ?? behaviour.sort;
  const setSort = (s: Sort) => setSorts((x) => ({ ...x, [list]: s }));

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of SMART_LISTS) c[s.key] = s.key === "done" ? 0 : filterItems(items, s.key, today).length;
    for (const o of options) c[`list:${o.id}`] = items.filter((i) => i.listId === o.id && !(i.kind === "task" && i.done)).length;
    for (const f of folders) c[`folder:${f.id}`] = filterItems(items, `folder:${f.id}`, today, folderLists).length;
    for (const x of sources) c[x.listId] = items.filter((i) => i.listId === x.listId && !i.done).length;
    return c;
  }, [items, options, folders, today, folderLists, sources]);

  // De open notitie houdt zijn plek in de lijst zolang hij open is.
  const frozen = useRef<{ id: string; at: string } | null>(null);
  useEffect(() => {
    const i = selectedId ? itemById.get(selectedId) : undefined;
    frozen.current = i ? { id: i.id, at: frozen.current?.id === i.id ? frozen.current.at : i.updatedAt } : null;
  }, [selectedId, itemById]);

  const visibleItems = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    // Net afgevinkt: nog even op zijn plek (doorgestreept), zodat je ziet wat er gebeurde.
    const pool = justDone.size ? items.map((i) => (justDone.has(i.id) && i.done ? { ...i, done: false } : i)) : items;
    const base = filterItems(pool, list, today, folderLists).map((i) => (justDone.has(i.id) ? (itemById.get(i.id) ?? i) : i));
    const found = q ? base.filter((i) => i.title.toLowerCase().includes(q) || textOf(i).toLowerCase().includes(q)) : base;
    const at = (i: NoteItem) => (frozen.current?.id === i.id ? frozen.current.at : i.updatedAt);
    const byDue = (a: NoteItem, b: NoteItem) => (a.due ?? "9999").localeCompare(b.due ?? "9999");
    const effective: Sort = list === "today" || list === "week" ? "due" : sort;
    const byPriority = (a: NoteItem, b: NoteItem) => b.priority - a.priority;
    return [...found].sort((a, b) =>
      effective === "title"
        ? (a.title || "").localeCompare(b.title || "", "nl", { sensitivity: "base" })
        : effective === "created"
          ? b.createdAt.localeCompare(a.createdAt)
          : effective === "due"
            ? (list === "today" || list === "week" ? byPriority(a, b) : 0) || byDue(a, b) || byPriority(a, b) || at(b).localeCompare(at(a))
            : effective === "priority"
              ? byPriority(a, b) || byDue(a, b) || at(b).localeCompare(at(a))
              : at(b).localeCompare(at(a)),
    );
  }, [items, list, today, folderLists, deferredQuery, sort, textOf, justDone, itemById]);

  /** Groepen in de lijstweergave: vastgezet, per dag (Vandaag/7 dagen), open, voltooid. */
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: NoteItem[]; collapsible?: boolean }[] = [];
    if (list === "today" || list === "week") {
      const overdue = visibleItems.filter((i) => dueDay(i.due)! < today);
      if (overdue.length) out.push({ key: "overdue", label: "Te laat", items: overdue });
      const days = [...new Set(visibleItems.map((i) => dueDay(i.due)!).filter((d) => d >= today))].sort();
      for (const d of days) out.push({ key: d, label: dayLabel(d, today), items: visibleItems.filter((i) => dueDay(i.due) === d) });
      return out;
    }
    const lingering = (i: NoteItem) => justDone.has(i.id);
    const pinned = list === "pinned" || list === "done" ? [] : visibleItems.filter((i) => i.pinned && (!i.done || lingering(i)));
    const done = singleList ? visibleItems.filter((i) => i.kind === "task" && i.done && !lingering(i)) : [];
    const rest = visibleItems.filter((i) => !pinned.includes(i) && !done.includes(i));
    if (pinned.length) out.push({ key: "pinned-group", label: "Vastgezet", items: pinned, collapsible: true });
    if (rest.length) out.push({ key: "rest", label: pinned.length ? (isTaskContext ? "Taken" : "Notities") : "", items: rest });
    if (done.length) out.push({ key: "done-group", label: "Voltooid", items: done, collapsible: true });
    return out;
  }, [visibleItems, list, today, singleList, isTaskContext, justDone]);
  const ordered = useMemo(
    () => (listView === "list" ? groups.flatMap((g) => (g.collapsible && closed.includes(g.key) ? [] : g.items)) : visibleItems),
    [groups, closed, listView, visibleItems],
  );
  const selected = selectedId ? (itemById.get(selectedId) ?? null) : null;

  // --- Notities openen: bewaren in de browser en de buren alvast ophalen ------------------------------------
  const cache = useRef(new Map<string, CachedNote>());
  const inflight = useRef(new Map<string, Promise<CachedNote>>());
  const who = useRef<{ userName: string; userId: string } | null>(null);
  const load = useCallback((id: string): Promise<CachedNote> => {
    const hit = cache.current.get(id);
    if (hit && who.current) return Promise.resolve(hit);
    const busy = inflight.current.get(id);
    if (busy) return busy;
    const p = openNote(id)
      .then((n) => {
        who.current = { userName: n.userName, userId: n.userId };
        if (!cache.current.has(id)) cache.current.set(id, { state: n.state, editable: n.editable });
        return cache.current.get(id)!;
      })
      .finally(() => inflight.current.delete(id));
    inflight.current.set(id, p);
    return p;
  }, []);
  const prefetch = useCallback((id: string) => void load(id).catch(() => {}), [load]);

  useEffect(() => {
    focusEditor.current = null;
    if (!selectedId || mode === "widget") {
      setNote(null);
      return;
    }
    let cancelled = false;
    setNoteError(null);
    const hit = cache.current.get(selectedId);
    if (hit && who.current) setNote({ id: selectedId, ...hit });
    else
      load(selectedId).then(
        (n) => !cancelled && setNote({ id: selectedId, ...n }),
        () => !cancelled && setNoteError("Dit kon niet geopend worden. Misschien is het verwijderd."),
      );
    const i = ordered.findIndex((r) => r.id === selectedId);
    for (const r of [ordered[i + 1], ordered[i - 1]]) if (r) prefetch(r.id);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, mode, load, prefetch]);

  // "Titel krijgt focus" geldt alleen voor wat net gemaakt is.
  useEffect(() => {
    const t = setTimeout(() => {
      if (focusOnOpen.current === "title") focusOnOpen.current = null;
    }, 100);
    return () => clearTimeout(t);
  }, [selectedId]);

  // Wat er in de editor gebeurt: de bewaarde versie bijwerken en de lijst live laten meelopen.
  const changeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDocChange = useCallback((id: string, doc: Y.Doc, local: boolean) => {
    if (local) setLiveTime((t) => ({ ...t, [id]: new Date().toISOString() }));
    if (changeTimer.current) clearTimeout(changeTimer.current);
    changeTimer.current = setTimeout(async () => {
      const Yjs = await import("yjs");
      const prev = cache.current.get(id);
      cache.current.set(id, { state: bytesToB64(Yjs.encodeStateAsUpdate(doc)), editable: prev?.editable ?? true });
      const text = extractText(doc).replace(/\s+/g, " ").trim().slice(0, PREVIEW);
      setLiveText((t) => (t[id] === text ? t : { ...t, [id]: text }));
    }, 250);
  }, []);

  // --- Velden die pas nodig zijn als je ze gebruikt (Vastgezet, Deadline, Klaar) ------------------------------
  /** target: "notes" of de lijst van een extra bron (TODO_LIST, CALENDAR_LIST). */
  const ensureFields = async (wanted: Wanted[], target: string = "notes"): Promise<DbSchema | null> => {
    const extra = target !== "notes" ? srcByList(target) : undefined;
    const src = extra ? { schema: extra.schema, api: extra.api, editable: extra.schemaEditable } : { schema, api, editable: schemaEditable };
    const missing = (s: DbSchema) => wanted.filter((w) => !s.properties.some((p) => p.type === w.type && p.name.trim().toLowerCase() === w.name.toLowerCase()));
    if (!missing(src.schema).length) return src.schema;
    if (!src.editable) {
      showToast("Je mag de velden van deze database niet aanpassen, dus dit kan hier niet.", { error: true });
      return null;
    }
    const created = missing(src.schema).map((w) => ({ id: newId("p"), name: w.name, type: w.type, ...(w.options ? { options: w.options } : {}) }));
    const add = (s: DbSchema): DbSchema => ({ ...s, properties: [...s.properties, ...created.filter((c) => missing(s).some((m) => m.name === c.name))] });
    const r = await src.api.saveSchema(add(src.schema), { apply: add, noUndo: true });
    return r?.ok ? r.schema : null;
  };
  const priorityField = (): Wanted => ({ name: PRIORITY_PROPERTY_NAME, type: "select", options: priorityOptions(() => newId("o")) });
  const REMINDER_FIELD: Wanted = { name: REMINDER_PROPERTY_NAME, type: "date" };
  const REPEAT_FIELD: Wanted = { name: REPEAT_PROPERTY_NAME, type: "text" };

  /** Herhaling zetten; zonder deadline begint hij vandaag. */
  const setRepeat = async (i: NoteItem, rule: Repeat | null) => {
    const s = await ensureFields(i.source === "notes" && rule && !i.due ? [REPEAT_FIELD, ...TASK_FIELDS] : [REPEAT_FIELD], i.source === "todo" ? i.listId! : "notes");
    const prop = s && noteRepeatProperty(s);
    if (!s || !prop) return;
    const props: Props = { [prop.id]: rule ? formatRepeat(rule) : null };
    if (rule && !i.due) {
      const due = i.source === "todo" ? statusDue(s) : noteDueProperty(s);
      if (due) props[due.id] = { start: today };
    }
    await apiOf(i).updateRow(i.id, { props });
    if (rule) showToast(repeatLabel(rule, i.due ?? today));
  };

  // --- Acties op items --------------------------------------------------------------------------------------
  const setDue = async (i: NoteItem, day: string | null) => {
    if (i.source === "assigned") {
      try {
        await updateAssignedTask(i.id, { deadline: day });
        await assigned?.reload();
      } catch {
        showToast("Verzetten is niet gelukt. Mag je deze taak bewerken?", { error: true });
      }
      return;
    }
    const src = srcOf(i);
    if (src) {
      const date = statusDue(src.schema);
      if (date) await src.api.updateRow(i.id, { props: { [date.id]: day ? { start: day } : null } });
      return;
    }
    const s = await ensureFields(TASK_FIELDS);
    const due = s && noteDueProperty(s);
    if (due) await api.updateRow(i.id, { props: { [due.id]: day ? { start: day } : null } });
  };

  /** Even laten staan (doorgestreept) na afvinken; weg na anderhalve seconde of bij ongedaan maken. */
  const linger = (id: string, on: boolean) =>
    setJustDone((x) => {
      if (on === x.has(id)) return x;
      const next = new Set(x);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  /** Feedback na afvinken: pling, het rondje springt op, en een melding met een knopje om het terug te draaien. */
  const celebrate = (i: NoteItem, undo: () => Promise<unknown>, extra?: string) => {
    playSound("complete");
    linger(i.id, true);
    setTimeout(() => linger(i.id, false), 1500);
    showToast(extra ? `Taak voltooid · ${extra}` : "Taak voltooid", {
      success: true,
      action: {
        label: "Ongedaan maken",
        icon: "undo",
        run: () => {
          linger(i.id, false);
          void undo().then(
            () => showToast(`"${i.title || "Naamloos"}" staat weer open`),
            () => showToast("Terugdraaien is niet gelukt. Zet hem zelf weer open.", { error: true }),
          );
        },
      },
    });
  };

  const toggleDone = async (i: NoteItem) => {
    // Herhalende taak of taak van een bord: via de server (die schuift de deadline door en bewaart een afgevinkt
    // exemplaar, of zet de status op Klaar).
    if (!i.done && (i.repeat || i.source === "assigned")) {
      const reload = () => (i.source === "assigned" ? assigned?.reload() : apiOf(i).reload(true));
      try {
        const r = await completeNoteTask(i.id);
        await reload();
        const extra = r.next ? `volgende keer ${dayLabel(r.next.slice(0, 10), today).toLowerCase()}` : i.source === "assigned" ? `op ${i.tag?.name ?? "het bord"} nu Klaar` : undefined;
        celebrate(i, async () => {
          await undoCompleteNoteTask(i.id, {
            ...r.undo,
            ...(r.undo.due !== undefined ? { due: r.undo.due?.slice(0, 16) ?? null } : {}),
            ...(r.undo.reminder !== undefined ? { reminder: r.undo.reminder?.slice(0, 16) ?? null } : {}),
          });
          await reload();
        }, extra);
      } catch {
        showToast("Afvinken is niet gelukt. Probeer het opnieuw.", { error: true });
      }
      return;
    }
    const src = srcOf(i);
    if (src) {
      const status = firstOfType(src.schema, "status");
      const target = status?.options?.find((o) => o.group === (i.done ? "todo" : "done"));
      if (!status || !target) return;
      const before = src.rows.find((r) => r.id === i.id)?.props[status.id] ?? null;
      // Meteen feedback; het opslaan loopt erachteraan.
      if (!i.done) celebrate(i, () => src.api.updateRow(i.id, { props: { [status.id]: before } }));
      await src.api.updateRow(i.id, { props: { [status.id]: target.id } });
      return;
    }
    const s = await ensureFields(TASK_FIELDS);
    const done = s && noteDoneProperty(s);
    if (!done) return;
    if (!i.done) celebrate(i, () => api.updateRow(i.id, { props: { [done.id]: false } }));
    await api.updateRow(i.id, { props: { [done.id]: !i.done } });
  };

  const togglePin = async (i: NoteItem) => {
    if (i.source !== "notes") return;
    const s = await ensureFields([{ name: PIN_PROPERTY_NAME, type: "checkbox" }]);
    const pin = s && notePinProperty(s);
    if (pin) await api.updateRow(i.id, { props: { [pin.id]: !i.pinned } });
  };

  const setPriority = async (i: NoteItem, level: Priority) => {
    const s = await ensureFields([priorityField()], i.source === "todo" ? i.listId! : "notes");
    const prop = s && notePriorityProperty(s);
    if (prop) await apiOf(i).updateRow(i.id, { props: { [prop.id]: priorityValue(prop, level) } });
  };

  const setReminder = async (i: NoteItem, value: string | null) => {
    const s = await ensureFields([REMINDER_FIELD], i.source === "todo" ? i.listId! : "notes");
    const prop = s && noteReminderProperty(s);
    if (!prop) return;
    await apiOf(i).updateRow(i.id, { props: { [prop.id]: value ? { start: value } : null } });
    if (value) showToast(`Herinnering: ${reminderLabel(value, today).toLowerCase()}`);
  };

  const moveToList = (i: NoteItem, optionId: string | null, feedback = false) => {
    if (i.source !== "notes" || !listProp || i.listId === optionId) return;
    const from = i.listId;
    void api.updateRow(i.id, { props: { [listProp.id]: optionId } });
    if (!feedback) return;
    const target = optionId ? options.find((o) => o.id === optionId) : null;
    // Het type volgt de lijst: van een notitielijst naar een takenlijst wordt het een taak (en andersom).
    const kindNow = i.done ? "task" : target ? listKind(target) : i.due ? "task" : "note";
    const change = kindNow !== i.kind ? (kindNow === "task" ? ", nu een taak" : ", nu een notitie") : "";
    showToast(`Verplaatst naar ${target ? `"${target.name || "Naamloos"}"` : "Postvak In"}${change}`, {
      action: { label: "Ongedaan maken", icon: "undo", run: () => void api.updateRow(i.id, { props: { [listProp.id]: from } }) },
    });
  };

  const remove = (i: NoteItem) => {
    const idx = ordered.findIndex((r) => r.id === i.id);
    const next = ordered[idx + 1] ?? ordered[idx - 1] ?? null;
    const a = apiOf(i);
    void a.removeRow(i.id);
    select(next && next.id !== i.id && window.matchMedia("(min-width: 900px)").matches ? next.id : null);
    showToast(`"${i.title || "Naamloos"}" staat in de prullenbak`, {
      action: { label: "Ongedaan maken", run: () => void a.undo().then((label) => label && showToast(label)) },
    });
  };

  const creating = useRef(false);
  /** Nieuw item in de lijst die open staat. In een takencontext herkent de titel datums ("morgen", "vrijdag", "op vr", "3-12"). */
  const create = async (rawTitle: string, focus: "title" | "body" | "stay", explicitDay?: string | null) => {
    if (creating.current) return;
    const toTodo = isStatusList ? (srcByList(list) ?? null) : null;
    if (toTodo ? !toTodo.editable : !editable) return;
    creating.current = true;
    try {
      // Herhaling ("elke maandag", "elke werkdag", …) eerst, dan datum en prioriteit uit wat overblijft.
      const repeated = isTaskContext && rawTitle ? parseQuickRepeat(rawTitle, today) : null;
      const parsed: { title: string; day: string | null; priority?: Priority } = rawTitle
        ? parseQuickAdd(repeated ? repeated.title : rawTitle, today, { dates: isTaskContext && !repeated })
        : { title: rawTitle, day: null };
      if (repeated) parsed.day = repeated.day;
      const day = explicitDay ?? parsed.day ?? (list === "today" || list === "week" ? today : null);
      let row: Row | undefined;
      if (toTodo) {
        const date = statusDue(toTodo.schema);
        row = await toTodo.api.addRow({ title: parsed.title, props: date && day ? { [date.id]: { start: day } } : {} });
      } else {
        const p: Props = {};
        let s: DbSchema | null = schema;
        if (day || (currentOption && listKind(currentOption) === "task")) s = await ensureFields(TASK_FIELDS);
        if (!s) return;
        const due = noteDueProperty(s);
        if (day && due) p[due.id] = { start: day };
        if (listProp && currentOption) p[listProp.id] = currentOption.id;
        if (list === "pinned") {
          const ps = await ensureFields([{ name: PIN_PROPERTY_NAME, type: "checkbox" }]);
          const pin = ps && notePinProperty(ps);
          if (pin) p[pin.id] = true;
        }
        row = await api.addRow({ title: parsed.title, props: p });
      }
      if (!row) return;
      if (parsed.priority) {
        const target = toTodo ? toTodo.listId : "notes";
        const ps = await ensureFields([priorityField()], target);
        const prop = ps && notePriorityProperty(ps);
        if (prop) await (toTodo ? toTodo.api : api).updateRow(row.id, { props: { [prop.id]: priorityValue(prop, parsed.priority) } });
      }
      if (repeated) {
        const target = toTodo ? toTodo.listId : "notes";
        const rs = await ensureFields([REPEAT_FIELD], target);
        const prop = rs && noteRepeatProperty(rs);
        if (prop) await (toTodo ? toTodo.api : api).updateRow(row.id, { props: { [prop.id]: formatRepeat(repeated.rule) } });
      }
      cache.current.set(row.id, { state: null, editable: true });
      // "stay": een taak snel erbij zetten en in het invoerveld blijven voor de volgende (zoals in TickTick).
      if (focus === "stay" && mode !== "widget") {
        const id = row.id;
        setTimeout(() => listRef.current?.querySelector<HTMLElement>(`[data-note="${id}"]`)?.scrollIntoView({ block: "nearest" }), 60);
      } else {
        focusOnOpen.current = focus === "stay" ? "body" : focus;
        if (mode === "widget") router.push(fullHref(row.id));
        else select(row.id);
      }
      if (repeated) showToast(`${repeatLabel(repeated.rule, repeated.day)}, eerste keer ${dayLabel(repeated.day, today).toLowerCase()}`);
      else if (parsed.day) showToast(`Deadline: ${dayLabel(parsed.day, today).toLowerCase()}`);
    } finally {
      creating.current = false;
    }
  };

  // --- Lijsten en mappen beheren (opties en mappen van het keuzeveld) ---------------------------------------
  const saveListProp = (change: (p: Property) => Property, undoLabel = "Lijsten teruggezet") => {
    if (!listProp) return;
    const apply = (s: DbSchema): DbSchema => ({ ...s, properties: s.properties.map((p) => (p.id === listProp.id ? change(p) : p)) });
    void api.saveSchema(apply(schema), { apply, undoLabel });
  };
  const patchList = (o: Option, patch: Partial<Option>) =>
    saveListProp((p) => ({ ...p, options: (p.options ?? []).map((x) => (x.id === o.id ? { ...x, ...patch } : x)) }));
  const addList = (name: string, kind: ItemKind, folder?: string) => {
    const clean = name.trim().slice(0, 100);
    if (!clean || !listProp) return;
    const existing = options.find((o) => o.name.toLowerCase() === clean.toLowerCase());
    if (existing) return setList(`list:${existing.id}`);
    const option: Option = { id: newId("o"), name: clean, color: PALETTE[options.length % PALETTE.length], kind, ...(folder ? { folder } : {}) };
    saveListProp((p) => ({ ...p, options: [...(p.options ?? []), option] }), `Lijst "${clean}" weggehaald`);
    setList(`list:${option.id}`);
  };
  const deleteList = (o: Option) => {
    saveListProp((p) => ({ ...p, options: (p.options ?? []).filter((x) => x.id !== o.id) }));
    if (list === `list:${o.id}`) setList("all");
    showToast(`Lijst "${o.name}" verwijderd; wat erin stond, staat nu in Postvak In`, {
      action: { label: "Ongedaan maken", run: () => void api.undo().then((label) => label && showToast(label)) },
    });
  };
  const addFolder = (name: string): string | null => {
    if (!listProp) return null;
    const id = newId("f");
    saveListProp((p) => ({ ...p, folders: [...(p.folders ?? []), { id, name: name.slice(0, 60) }] }), `Map "${name}" weggehaald`);
    return id;
  };
  const renameFolder = (id: string, name: string) => saveListProp((p) => ({ ...p, folders: (p.folders ?? []).map((f) => (f.id === id ? { ...f, name: name.slice(0, 60) } : f)) }));
  const deleteFolder = (id: string) => {
    saveListProp((p) => ({
      ...p,
      folders: (p.folders ?? []).filter((f) => f.id !== id),
      options: (p.options ?? []).map((o) => (o.folder === id ? { ...o, folder: undefined } : o)),
    }));
    if (list === `folder:${id}`) setList("all");
  };
  const setListView = (v: ListView) => {
    if (currentOption && schemaEditable) patchList(currentOption, { view: v });
    else setViews((x) => ({ ...x, [list]: v }));
  };

  // --- Toetsenbord ----------------------------------------------------------------------------------------
  const move = useCallback(
    (dir: 1 | -1) => {
      const i = ordered.findIndex((r) => r.id === selectedId);
      const next = ordered[i < 0 ? 0 : Math.min(ordered.length - 1, Math.max(0, i + dir))];
      if (!next) return;
      select(next.id);
      listRef.current?.querySelector<HTMLElement>(`[data-note="${next.id}"]`)?.focus();
    },
    [ordered, selectedId, select],
  );
  const backToList = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (selectedId) listRef.current?.querySelector<HTMLElement>(`[data-note="${selectedId}"]`)?.focus();
    if (!window.matchMedia("(min-width: 900px)").matches || listView !== "list") select(null);
  }, [selectedId, select, listView]);

  // Op het volle scherm overal: N nieuw, T snel toevoegen, / zoeken, ↑/↓ wisselen, spatie afvinken, Esc terug.
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && (document.activeElement?.closest(".tt-detail") || selectedId)) {
        if (document.querySelector(".bn-suggestion-menu, [role='dialog']")) return;
        e.preventDefault();
        backToList();
        return;
      }
      if (isTyping(e.target)) return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        void create("", "title");
      } else if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        addRef.current?.focus();
      } else if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        move(1);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        move(-1);
      } else if (e.key === "Enter" && selectedId && document.activeElement?.closest(".tt-notes")) {
        e.preventDefault();
        focusEditor.current?.();
      } else if (e.key === " " && selected?.kind === "task" && document.activeElement?.closest(".tt-notes")) {
        e.preventDefault();
        void toggleDone(selected);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  const onListKey = (e: React.KeyboardEvent) => {
    if (full || isTyping(e.target)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    }
  };

  // --- Focus (pomodoro) op een taak ----------------------------------------------------------------------------
  const { focus: focusNow } = useFocusState();
  const startFocusOn = async (i: NoteItem) => {
    unlockAudio();
    const t = focusNow?.timer ?? null;
    // Loopt er al een focus, dan gaat die verder op deze taak.
    if (t && isRunning(t) && t.phase === "focus") {
      const r = await runFocus(setFocusTaskAction(i.id));
      if (r) showToast(`Je focus loopt nu op "${i.title || "Naamloos"}"`, { href: "/focus", linkText: "Naar Focus" });
      return;
    }
    const r = await runFocus(startFocusAction({ pageId: i.id }));
    if (r) router.push("/focus");
  };

  // --- Rechtermuisknop en slepen naar de zijbalk ---------------------------------------------------------------
  const openMenu = (id: string, e: React.MouseEvent | React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const at = "clientX" in e && (e.clientX || e.clientY) ? { x: e.clientX, y: e.clientY } : { x: r.left + 24, y: r.bottom - 4 };
    setMenu({ id, ...at, from: el });
  };
  const closeMenu = useCallback(
    (refocus: boolean) => {
      if (refocus) menu?.from?.focus?.();
      setMenu(null);
    },
    [menu],
  );
  const menuItem = menu ? itemById.get(menu.id) : undefined;

  /** Waar je een item op kunt laten vallen in de zijbalk, en wat er dan gebeurt. */
  const dropAction = (key: string, i: NoteItem): { ok: true; run: () => void } | { ok: false; why: string } => {
    if (!editableOf(i)) return { ok: false, why: "Je mag dit niet bewerken." };
    const notesOnly = { ok: false as const, why: "Dit verplaatsen kan niet: zo'n taak blijft in zijn eigen lijst of op zijn bord." };
    if (key.startsWith("list:")) return i.source === "notes" ? { ok: true, run: () => moveToList(i, key.slice(5), true) } : notesOnly;
    if (key === "inbox") return i.source === "notes" ? { ok: true, run: () => moveToList(i, null, true) } : notesOnly;
    if (key === "pinned")
      return i.source === "notes"
        ? { ok: true, run: () => void (!i.pinned && togglePin(i).then(() => showToast("Vastgezet", { action: { label: "Ongedaan maken", icon: "undo", run: () => void togglePin({ ...i, pinned: true }) } }))) }
        : { ok: false, why: "Vastzetten kan alleen in je Notities." };
    if (key === "today" || key === "week") {
      if (i.kind !== "task") return { ok: false, why: "Een notitie heeft geen deadline. Zet hem eerst in een takenlijst." };
      const day = key === "today" ? today : addDays(today, 1);
      return { ok: true, run: () => void setDue(i, day).then(() => showToast(`Deadline: ${dayLabel(day, today).toLowerCase()}`)) };
    }
    if (key === "done") return i.kind === "task" ? { ok: true, run: () => void (!i.done && toggleDone(i)) } : { ok: false, why: "Alleen taken kun je afvinken." };
    return { ok: false, why: "Hier kun je niets neerzetten." };
  };
  const dropProps = (key: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG)) return;
      const i = dragId ? itemById.get(dragId) : undefined;
      // Bekend item dat hier niet kan: geen neerzet-plek tonen.
      if (i && !dropAction(key, i).ok) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropOver !== key) setDropOver(key);
    },
    onDragLeave: () => setDropOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDropOver(null);
      setDragId(null);
      const i = itemById.get(e.dataTransfer.getData(DRAG));
      if (!i) return;
      const a = dropAction(key, i);
      if (a.ok) a.run();
      else showToast(a.why);
    },
  });

  // --- Weergave van één item --------------------------------------------------------------------------------
  const listTitle = (() => {
    const smart = SMART_LISTS.find((s) => s.key === list);
    if (smart) return smart.label;
    if (isStatusList) return srcByList(list)?.title || (list === TODO_LIST ? "To Do" : "Kalender en taken");
    if (currentOption) return currentOption.name || "Naamloos";
    if (list.startsWith("folder:")) return folders.find((f) => f.id === list.slice(7))?.name ?? "Map";
    return "Alles";
  })();
  const showListChip = !singleList;

  const itemBody = (i: NoteItem, opts: { card?: boolean } = {}) => {
    const opt = optionOf(i);
    const text = i.kind === "note" || opts.card ? textOf(i) : "";
    return (
      <>
        <span className="tt-note-title">
          {i.kind === "task" && <CheckButton done={i.done} pop={justDone.has(i.id)} priority={i.priority} disabled={!editableOf(i)} onToggle={() => void toggleDone(i)} label={i.done ? "Weer openzetten" : "Afvinken"} />}
          <span className={i.kind === "task" && i.done ? "done" : undefined}>{i.title || "Naamloos"}</span>
          {i.kind === "note" && i.priority > 0 && <Flag aria-label={`Prioriteit ${PRIORITY_NAMES[i.priority].toLowerCase()}`} className={`tt-flag p-${i.priority}`} />}
          {i.pinned && <Pin aria-label="Vastgezet" className="tt-pin-mark" />}
        </span>
        {text && <span className="tt-note-preview">{text}</span>}
        <span className="tt-note-meta">
          {i.kind === "task" ? <DueLabel due={i.due} today={today} done={i.done} /> : noteDate(sort === "created" ? i.createdAt : (liveTime[i.id] ?? i.updatedAt))}
          {i.repeat && !i.done && (
            <span className="tt-meta-chip" title={repeatLabel(i.repeat, i.due)}>
              <RepeatIcon aria-label="Herhaalt" className="tt-meta-icon" />
            </span>
          )}
          {i.reminder && !i.done && (
            <span className="tt-meta-chip" title={`Herinnering ${reminderLabel(i.reminder, today)}`}>
              <Bell aria-label="Herinnering" className="tt-meta-icon" />
            </span>
          )}
          {showListChip && opt && (
            <span className="tt-meta-chip">
              <span className={`tt-dot c-${opt.color}`} aria-hidden />
              {opt.name}
            </span>
          )}
          {showListChip && i.source === "todo" && (
            <span className="tt-meta-chip">
              <SquareCheckBig aria-hidden className="tt-meta-icon" />
              {srcOf(i)?.title || "To Do"}
            </span>
          )}
          {i.tag && (
            <span className="tt-meta-chip">
              <span className={`tt-dot c-${i.tag.color}`} aria-hidden />
              {i.tag.name}
            </span>
          )}
        </span>
      </>
    );
  };

  const noteItem = (i: NoteItem) => {
    if (mode === "widget")
      return (
        <li key={i.id}>
          {/* In de editor komt een klik op een gewone link niet aan; daarom zelf navigeren. */}
          <a href={fullHref(i.id)} className={"tt-note" + (i.kind === "task" ? " task" : "")} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => (e.preventDefault(), router.push(fullHref(i.id)))}>
            {itemBody(i)}
          </a>
        </li>
      );
    return (
      <li key={i.id}>
        <div
          role="button"
          tabIndex={0}
          data-note={i.id}
          aria-haspopup="menu"
          draggable={editableOf(i)}
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG, i.id);
            e.dataTransfer.effectAllowed = "move";
            setDragId(i.id);
          }}
          onDragEnd={() => (setDragId(null), setDropOver(null))}
          className={
            "tt-note" +
            (i.kind === "task" ? " task" : "") +
            (i.id === selectedId ? " active" : "") +
            (justDone.has(i.id) ? " just-done" : "") +
            (dragId === i.id ? " dragging" : "") +
            (menu?.id === i.id ? " menu-open" : "")
          }
          onClick={() => select(i.id)}
          onContextMenu={(e) => openMenu(i.id, e)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !full) {
              e.preventDefault();
              select(i.id);
            } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) openMenu(i.id, e);
          }}
          onPointerEnter={() => prefetch(i.id)}
          onFocus={() => prefetch(i.id)}
          aria-current={i.id === selectedId ? "true" : undefined}
        >
          {itemBody(i)}
        </div>
      </li>
    );
  };

  // --- Blok op een andere pagina: wat vandaag moet, vastgezet en recent ---------------------------------------
  if (mode === "widget") {
    const open = filterItems(items, "all", today);
    const dueNow = open.filter((i) => i.kind === "task" && i.due && dueDay(i.due)! <= today);
    const pinned = open.filter((i) => i.pinned && !dueNow.includes(i));
    const recent = open.filter((i) => !dueNow.includes(i) && !pinned.includes(i)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const shown = [...dueNow, ...pinned, ...recent].slice(0, WIDGET_ROWS);
    const go = (href: string) => (e: React.MouseEvent) => (e.preventDefault(), router.push(href));
    return (
      <div className="tt-widget">
        <div className="tt-widget-head">
          <a href={fullHref()} className="tt-widget-title" onMouseDown={(e) => e.stopPropagation()} onClick={go(fullHref())}>
            <NotebookText aria-hidden /> {databaseTitle || "Notities"}
          </a>
          <span className="tt-count">{open.length}</span>
          {dueNow.length > 0 && <span className="tt-due today">{dueNow.length} vandaag</span>}
          <a href={fullHref()} className="btn ghost small tt-widget-all" onMouseDown={(e) => e.stopPropagation()} onClick={go(fullHref())}>
            Alles openen <Maximize2 aria-hidden />
          </a>
        </div>
        {editable && <QuickAdd value={draft} onChange={setDraft} onSubmit={(t) => void create(t, "body")} placeholder="Notitie toevoegen" />}
        <ul className="tt-widget-list">{shown.map(noteItem)}</ul>
        {!items.length && <p className="muted tt-empty">Nog niets.</p>}
      </div>
    );
  }

  // --- Zijbalk ----------------------------------------------------------------------------------------------
  const sideItem = (key: string, label: string, icon: React.ReactNode, count: number | undefined, menu?: React.ReactNode) => (
    <li key={key} className="tt-list-row">
      <button
        type="button"
        className={"tt-list" + (list === key ? " active" : "") + (dropOver === key ? " drop-ok" : "")}
        onClick={() => setList(key)}
        aria-current={list === key ? "true" : undefined}
        {...(editable ? dropProps(key) : {})}
      >
        {icon}
        <span className="tt-list-name">{label}</span>
        <span className="tt-count">{count || ""}</span>
      </button>
      {menu}
    </li>
  );
  const listMenu = (o: Option) =>
    schemaEditable ? (
      <Popover label={`Lijst ${o.name} aanpassen`} trigger={<MoreHorizontal aria-hidden />} triggerClassName="tt-list-menu" width={250}>
        {(close) => <ListMenu option={o} folders={folders} onChange={(patch) => patchList(o, patch)} onNewFolder={addFolder} onDelete={() => (deleteList(o), close())} />}
      </Popover>
    ) : undefined;
  const listIcon = (o: Option) =>
    listKind(o) === "task" ? <SquareCheckBig aria-hidden className={`tt-list-icon tt-ink c-${o.color}`} /> : <span className={`tt-dot c-${o.color}`} aria-hidden />;
  const looseLists = options.filter((o) => !o.folder || !folders.some((f) => f.id === o.folder));

  const viewSwitch = (
    <div className="tt-seg tt-view-switch" role="radiogroup" aria-label="Weergave">
      {(["list", "board", "calendar"] as ListView[]).map((v) => {
        const Icon = v === "list" ? ListIcon : v === "board" ? Columns3 : CalendarDays;
        return (
          <button key={v} type="button" role="radio" aria-checked={listView === v} className={listView === v ? "on" : ""} title={VIEW_LABELS[v]} aria-label={VIEW_LABELS[v]} onClick={() => setListView(v)}>
            <Icon aria-hidden />
          </button>
        );
      })}
    </div>
  );

  // Bord: één lijst (of Vandaag/7 dagen) op deadline; anders per lijst.
  const byDue = singleList || list === "today" || list === "week" || list === "done";
  const boardColumns: { key: string; label: string; color?: Option["color"] | null; items: NoteItem[] }[] = (() => {
    if (byDue) return dueColumns(singleList ? filterItems(items, list, today) : visibleItems, today);
    const cols: { key: string; label: string; color?: Option["color"] | null; items: NoteItem[] }[] = [];
    if (list === "all") {
      for (const x of sources) cols.push({ key: x.listId, label: x.title, items: visibleItems.filter((i) => i.listId === x.listId) });
      if (assigned?.show) cols.push({ key: ASSIGNED_LIST, label: "Toegewezen aan mij", items: visibleItems.filter((i) => i.source === "assigned") });
    }
    for (const o of list.startsWith("folder:") ? options.filter((x) => x.folder === list.slice(7)) : options)
      cols.push({ key: o.id, label: o.name || "Naamloos", color: o.color, items: visibleItems.filter((i) => i.listId === o.id) });
    if (list !== "pinned" && !list.startsWith("folder:")) cols.push({ key: "inbox", label: "Postvak In", items: visibleItems.filter((i) => i.source === "notes" && i.listId === null) });
    return cols;
  })();
  const onBoardDrop = (itemId: string, col: string) => {
    const i = itemById.get(itemId);
    if (!i) return;
    if (byDue) {
      if (col === "done") return void (!i.done && toggleDone(i));
      if (col === "overdue") return;
      if (i.done) void toggleDone(i);
      const day = col === "today" ? today : col === "week" ? addDays(today, 1) : col === "later" ? addDays(today, 7) : null;
      void setDue(i, day);
      return;
    }
    if (i.source !== "notes" || col === TODO_LIST || col === CALENDAR_LIST || col === ASSIGNED_LIST) return void showToast("Dit verplaatsen kan niet: zo'n taak blijft in zijn eigen lijst of op zijn bord.");
    moveToList(i, col === "inbox" ? null : col);
  };

  const calendarItems = list === "today" || list === "week" ? filterItems(items, "all", today) : singleList ? filterItems(items, list, today) : visibleItems;
  const wide = listView !== "list";
  const selectedTitle = (selected?.source === "todo" ? srcOf(selected)?.rows : selected?.source === "notes" ? rows : undefined)?.find((r) => r.id === selected?.id)?.title ?? selected?.title ?? "";
  /**
   * Of een deadline hier zinvol is: bij taken, en in Postvak In (een deadline maakt er een taak van). Een notitie in een
   * notitielijst krijgt er geen; heeft hij er al een (van vroeger), dan kun je die nog zien en weghalen.
   */
  const datesFor = (i: NoteItem) => i.kind === "task" || !(i.source === "notes" && optionOf(i));
  const dueClass = (i: NoteItem) => (!i.due ? " empty" : i.done ? "" : dueDay(i.due)! < today ? " overdue" : dueDay(i.due) === today ? " today" : "");

  return (
    <div
      ref={rootRef}
      className={`tt tt-${mode}` + (selected ? " tt-has-note" : "") + (sideOpen ? "" : " tt-side-closed") + (wide ? " tt-wide" : "")}
      style={layout.desktop ? { gridTemplateColumns: layout.columns({ sideOpen, wide, detailOpen: Boolean(selected) }) } : undefined}
    >
      {layout.desktop && sideOpen && <ColumnHandle label="Breedte van de lijsten" which="side" layout={layout} left={layout.widths.side} />}
      {layout.desktop && !wide && <ColumnHandle label="Breedte van het overzicht" which="list" layout={layout} left={(sideOpen ? layout.widths.side : 0) + layout.widths.list} />}
      {layout.desktop && wide && selected && <ColumnHandle label="Breedte van de notitie" which="detail" layout={layout} right={layout.widths.detail} />}
      <nav className="tt-side" aria-label="Lijsten">
        <ul>
          {SMART_LISTS.filter((s) => s.key !== "done" && (s.key !== "assigned" || assigned?.show)).map((s) => {
            const Icon = SMART_ICONS[s.key];
            return sideItem(s.key, s.label, <Icon aria-hidden className="tt-list-icon" />, counts[s.key]);
          })}
        </ul>
        <p className="tt-side-head">Lijsten</p>
        <ul>
          {sources.map((x) => sideItem(x.listId, x.title, x.listId === CALENDAR_LIST ? <CalendarDays aria-hidden className="tt-list-icon" /> : <SquareCheckBig aria-hidden className="tt-list-icon" />, counts[x.listId]))}
          {looseLists.map((o) => sideItem(`list:${o.id}`, o.name || "Naamloos", listIcon(o), counts[`list:${o.id}`], listMenu(o)))}
          {folders.map((f) => {
            const open = !closed.includes(`folder:${f.id}`);
            const inFolder = options.filter((o) => o.folder === f.id);
            return (
              <li key={f.id} className="tt-folder">
                <div className="tt-list-row">
                  <button type="button" className={"tt-list" + (list === `folder:${f.id}` ? " active" : "")} onClick={() => setList(`folder:${f.id}`)}>
                    <span
                      role="button"
                      tabIndex={0}
                      className="tt-folder-toggle"
                      aria-label={open ? `Map ${f.name} inklappen` : `Map ${f.name} uitklappen`}
                      aria-expanded={open}
                      onClick={(e) => (e.stopPropagation(), toggleClosed(`folder:${f.id}`))}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), e.stopPropagation(), toggleClosed(`folder:${f.id}`))}
                    >
                      {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                    </span>
                    <Folder aria-hidden className="tt-list-icon" />
                    <span className="tt-list-name">{f.name}</span>
                    <span className="tt-count">{counts[`folder:${f.id}`] || ""}</span>
                  </button>
                  {schemaEditable && (
                    <Popover label={`Map ${f.name} aanpassen`} trigger={<MoreHorizontal aria-hidden />} triggerClassName="tt-list-menu" width={230}>
                      {(close) => <FolderMenu name={f.name} onRename={(n) => renameFolder(f.id, n)} onDelete={() => (deleteFolder(f.id), close())} />}
                    </Popover>
                  )}
                </div>
                {open && <ul className="tt-folder-lists">{inFolder.map((o) => sideItem(`list:${o.id}`, o.name || "Naamloos", listIcon(o), counts[`list:${o.id}`], listMenu(o)))}</ul>}
              </li>
            );
          })}
        </ul>
        {!listProp && <p className="muted tt-hint">Voeg een veld van het type Keuze toe; de opties worden je lijsten.</p>}
        {listProp && schemaEditable && editable && (
          <div className="tt-side-add">
            {newList === null ? (
              <button type="button" className="btn ghost small tt-add-list" onClick={() => setNewList({ kind: null, name: "" })} aria-haspopup="true">
                <Plus aria-hidden /> Lijst
              </button>
            ) : (
              <div
                ref={newListRef}
                className="tt-new-list"
                onBlur={(e) => !newListRef.current?.contains(e.relatedTarget as Node | null) && setNewList(null)}
                onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), setNewList(null))}
              >
                {newList.kind === null ? (
                  <>
                    <p className="tt-new-list-q" id="tt-new-list-q">Wat voor lijst?</p>
                    <div className="tt-kind-choice" role="group" aria-labelledby="tt-new-list-q">
                      <button type="button" autoFocus onClick={() => setNewList({ kind: "note", name: newList.name })}>
                        <NotebookText aria-hidden /> Notities
                        <small>Om te schrijven</small>
                      </button>
                      <button type="button" onClick={() => setNewList({ kind: "task", name: newList.name })}>
                        <SquareCheckBig aria-hidden /> Taken
                        <small>Om af te vinken</small>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="tt-new-list-name">
                    <button
                      type="button"
                      className="tt-kind-badge"
                      onClick={() => setNewList({ kind: null, name: newList.name })}
                      title={newList.kind === "task" ? "Takenlijst (klik om te wisselen)" : "Notitielijst (klik om te wisselen)"}
                      aria-label={newList.kind === "task" ? "Takenlijst, ander type kiezen" : "Notitielijst, ander type kiezen"}
                    >
                      {newList.kind === "task" ? <SquareCheckBig aria-hidden /> : <NotebookText aria-hidden />}
                    </button>
                    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                      className="tt-input"
                      autoFocus
                      value={newList.name}
                      placeholder={newList.kind === "task" ? "Naam van de takenlijst…" : "Naam van de notitielijst…"}
                      aria-label={newList.kind === "task" ? "Naam van de nieuwe takenlijst" : "Naam van de nieuwe notitielijst"}
                      onChange={(e) => setNewList({ kind: newList.kind, name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newList.kind) {
                          addList(newList.name, newList.kind, list.startsWith("folder:") ? list.slice(7) : undefined);
                          setNewList(null);
                        }
                      }}
                    />
                  </div>
                )}
              </div>
            )}
            <NewFolderButton onCreate={(n) => addFolder(n)} />
          </div>
        )}
        <div className="tt-side-foot">
          <ul>{sideItem("done", "Voltooid", <CircleCheckBig aria-hidden className="tt-list-icon" />, undefined)}</ul>
          <Popover label="Instellingen" trigger={<Settings2 aria-hidden />} triggerClassName="btn ghost small tt-icon-btn tt-side-settings" width={280}>
            {() => (
              <div className="tt-list-edit">
                <label className="tt-check-label tt-setting tt-sound-toggle">
                  <input
                    type="checkbox"
                    checked={sound}
                    onChange={(e) => {
                      setSoundsEnabled(e.target.checked);
                      setSound(e.target.checked);
                      if (e.target.checked) playSound("complete");
                    }}
                  />
                  <span>
                    <b>Geluid bij afvinken</b>
                    <span className="muted">Een korte pling als je een taak afvinkt. Geldt in deze browser.</span>
                  </span>
                </label>
                {assigned && (
                  <label className="tt-check-label tt-setting">
                    <input type="checkbox" checked={assigned.show} onChange={(e) => assigned.onToggle(e.target.checked)} />
                    <span>
                      <b>Taken van borden en gedeelde databases tonen</b>
                      <span className="muted">
                        Wat je daar is toegewezen, staat dan ook hier (Toegewezen aan mij, Vandaag, Volgende 7 dagen), op Overzicht en in je herinneringen. Afvinken
                        en verzetten kan hier; de taak blijft op het bord.
                      </span>
                    </span>
                  </label>
                )}
              </div>
            )}
          </Popover>
        </div>
      </nav>

      <section className="tt-middle" aria-label={listTitle} onKeyDown={onListKey}>
        <div className="tt-middle-head">
          <button type="button" className="btn ghost small tt-side-toggle" onClick={() => setSideOpen((o) => !o)} aria-pressed={sideOpen} title={sideOpen ? "Lijsten verbergen" : "Lijsten tonen"} aria-label={sideOpen ? "Lijsten verbergen" : "Lijsten tonen"}>
            <PanelLeft aria-hidden />
          </button>
          <h2>{listTitle}</h2>
          {viewSwitch}
          {listView === "list" && list !== "today" && list !== "week" && (
            <button
              type="button"
              className="btn ghost small"
              title={`Sorteren: ${SORT_LABELS[sort]}`}
              aria-label={`Sorteren: ${SORT_LABELS[sort]}. Klik voor de volgende sortering.`}
              onClick={() => setSort(SORT_ORDER[(SORT_ORDER.indexOf(sort) + 1) % SORT_ORDER.length])}
            >
              <ArrowDownUp aria-hidden />
            </button>
          )}
          {editable && list !== "done" && (
            <button type="button" className="btn ghost small" onClick={() => void create("", "title")} title={full ? "Nieuw (N)" : "Nieuw"} aria-label={isTaskContext ? "Nieuwe taak" : "Nieuwe notitie"}>
              <SquarePen aria-hidden />
            </button>
          )}
          {mode === "page" && (
            <Link href={fullHref(selectedId ?? undefined)} className="btn ghost small" title="Openen op het scherm Notities" aria-label="Openen op het scherm Notities">
              <Maximize2 aria-hidden />
            </Link>
          )}
        </div>
        {(isStatusList ? srcByList(list)?.editable : editable) && list !== "done" && list !== ASSIGNED_LIST && (
          <QuickAdd
            inputRef={addRef}
            value={draft}
            onChange={setDraft}
            onSubmit={(t) => void create(t, behaviour.quickAddOpens ? "body" : "stay")}
            placeholder={behaviour.placeholder}
          />
        )}
        {listView === "list" && (
          <label className="tt-search">
            <Search aria-hidden className="tt-add-icon" />
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
              ref={searchRef}
              className="tt-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setQuery("");
                  (e.target as HTMLInputElement).blur();
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  move(1);
                }
              }}
              placeholder={full ? "Zoeken (/)" : "Zoeken"}
              aria-label="Zoeken in titel en tekst"
            />
          </label>
        )}
        {listView === "list" && (
          <div className="tt-notes" ref={listRef}>
            {groups.map((g) => (
              <div key={g.key}>
                {g.label &&
                  (g.collapsible ? (
                    <button type="button" className="tt-group" onClick={() => toggleClosed(g.key)} aria-expanded={!closed.includes(g.key)}>
                      <ChevronDown aria-hidden className={"tt-chevron" + (closed.includes(g.key) ? " closed" : "")} />
                      {g.label} <span className="tt-count">{g.items.length}</span>
                    </button>
                  ) : (
                    <p className={"tt-group tt-group-static" + (g.key === "overdue" ? " overdue" : "")}>
                      {g.label} <span className="tt-count">{g.items.length}</span>
                    </p>
                  ))}
                {!(g.collapsible && closed.includes(g.key)) && <ul>{g.items.map(noteItem)}</ul>}
              </div>
            ))}
            {!groups.length && (
              <p className="muted tt-empty">
                {query
                  ? "Niets gevonden."
                  : list === "today"
                    ? "Niets voor vandaag. Lekker bezig!"
                    : list === "week"
                      ? "Niets met een deadline deze week."
                      : list === "done"
                        ? "Nog niets afgevinkt."
                        : list === "pinned"
                          ? "Nog niets vastgezet."
                          : editable
                            ? behaviour.empty
                            : "Nog leeg."}
              </p>
            )}
          </div>
        )}
        {listView === "board" && (
          <NotesBoard
            columns={boardColumns}
            selectedId={selectedId}
            onSelect={(id) => select(id)}
            renderCard={(i) => itemBody(i, { card: true })}
            onDrop={editable ? onBoardDrop : undefined}
            onContextMenu={openMenu}
          />
        )}
        {listView === "calendar" && (
          <NotesCalendar
            items={calendarItems}
            today={today}
            selectedId={selectedId}
            onSelect={(id) => select(id)}
            onMove={
              editable
                ? (id, day) => {
                    const i = itemById.get(id);
                    if (i) void setDue(i, day);
                  }
                : undefined
            }
            onCreate={editable ? (day) => void create("", "title", day) : undefined}
            onContextMenu={openMenu}
          />
        )}
      </section>

      <section className="tt-detail" aria-label={selected?.kind === "task" ? "Taak" : "Notitie"}>
        {!selected ? (
          <div className="tt-empty-detail">
            <NotebookText aria-hidden />
            <p className="muted">{editable ? (full ? "Kies iets uit de lijst, of druk op N voor iets nieuws." : "Kies iets uit de lijst, of maak iets nieuws.") : "Kies iets uit de lijst."}</p>
          </div>
        ) : (
          <>
            <div className="tt-detail-bar">
              <button type="button" className="btn ghost small tt-back" onClick={() => select(null)} aria-label="Terug naar de lijst">
                <ChevronLeft aria-hidden /> {listTitle}
              </button>
              {selected.kind === "task" && <CheckButton done={selected.done} priority={selected.priority} disabled={!editableOf(selected)} onToggle={() => void toggleDone(selected)} label={selected.done ? "Weer openzetten" : "Afvinken"} />}
              {(datesFor(selected) || selected.due) && (
                <label className={"tt-due-chip" + dueClass(selected)} title="Deadline">
                  <CalendarDays aria-hidden />
                  <span>{selected.due ? dayLabel(dueDay(selected.due)!, today) : "Deadline"}</span>
                  <input type="date" value={dueDay(selected.due) ?? ""} disabled={!editableOf(selected)} aria-label="Deadline" onChange={(e) => void setDue(selected, e.target.value || null)} />
                </label>
              )}
              {selected.due && editableOf(selected) && (
                <button type="button" className="btn ghost small tt-icon-btn" onClick={() => void setDue(selected, null)} aria-label="Deadline weghalen" title="Deadline weghalen">
                  <X aria-hidden />
                </button>
              )}
              {editableOf(selected) && selected.source !== "assigned" && (
                <Popover
                  label={`Prioriteit: ${PRIORITY_NAMES[selected.priority].toLowerCase()}`}
                  trigger={<Flag aria-hidden className={`tt-flag p-${selected.priority}`} />}
                  triggerClassName={"btn ghost small tt-icon-btn" + (selected.priority ? " set" : "")}
                  width={180}
                >
                  {(close) => <PriorityMenu value={selected.priority} onChange={(p) => (close(), void setPriority(selected, p))} />}
                </Popover>
              )}
              {editableOf(selected) && selected.source !== "assigned" && (
                <Popover
                  label={selected.reminder ? `Herinnering ${reminderLabel(selected.reminder, today)}` : "Herinnering"}
                  trigger={
                    <>
                      <Bell aria-hidden />
                      {selected.reminder && <span className="tt-reminder-label">{reminderLabel(selected.reminder, today)}</span>}
                    </>
                  }
                  triggerClassName={"btn ghost small tt-reminder-btn" + (selected.reminder ? " set" : "")}
                  width={280}
                >
                  {(close) => <ReminderMenu value={selected.reminder} due={selected.due} today={today} onChange={(v) => (close(), void setReminder(selected, v))} />}
                </Popover>
              )}
              {editableOf(selected) && selected.source !== "assigned" && (selected.kind === "task" || selected.repeat) && (
                <Popover
                  label={selected.repeat ? repeatLabel(selected.repeat, selected.due) : "Herhalen"}
                  trigger={
                    <>
                      <RepeatIcon aria-hidden />
                      {selected.repeat && <span className="tt-reminder-label">{repeatLabel(selected.repeat, selected.due)}</span>}
                    </>
                  }
                  triggerClassName={"btn ghost small tt-reminder-btn tt-repeat-btn" + (selected.repeat ? " set" : "")}
                  width={300}
                >
                  {(close) => <RepeatMenu value={selected.repeat} due={selected.due} today={today} onChange={(r) => (close(), void setRepeat(selected, r))} />}
                </Popover>
              )}
              {selected.source === "notes" && listProp ? (
                <span className={"tt-chip-select" + (optionOf(selected) ? ` c-${optionOf(selected)!.color}` : "")}>
                  <select aria-label="Lijst" value={selected.listId ?? ""} disabled={!editable} onChange={(e) => moveToList(selected, e.target.value || null)}>
                    <option value="">Postvak In</option>
                    {options.map((o) => (
                      <option key={o.id} value={o.id}>{o.name || "Naamloos"}</option>
                    ))}
                  </select>
                </span>
              ) : selected.source === "todo" ? (
                <span className="tt-chip-select tt-chip-static">
                  <SquareCheckBig aria-hidden /> {srcOf(selected)?.title || "To Do"}
                </span>
              ) : selected.source === "assigned" ? (
                <span className="tt-chip-select tt-chip-static" title="Toegewezen op een bord of in een gedeelde database">
                  <Users aria-hidden /> {selected.tag?.name ?? "Bord"}
                </span>
              ) : null}
              <span className="tt-detail-spacer" />
              {selected.source === "notes" && editable && (pinProp || schemaEditable) && (
                <button
                  type="button"
                  className={"btn ghost small tt-icon-btn" + (selected.pinned ? " on" : "")}
                  onClick={() => void togglePin(selected)}
                  aria-pressed={selected.pinned}
                  title={selected.pinned ? "Losmaken" : "Vastzetten"}
                  aria-label={selected.pinned ? "Losmaken" : "Vastzetten"}
                >
                  <Pin aria-hidden />
                </button>
              )}
              <Popover label="Meer" trigger={<MoreHorizontal aria-hidden />} triggerClassName="btn ghost small tt-icon-btn" width={230}>
                {(close) => (
                  <ul className="opt-list">
                    <li>
                      <Link href={`/p/${selected.id}`} onClick={close}>
                        <ExternalLink className="inline-icon" aria-hidden /> Openen als pagina
                      </Link>
                    </li>
                    {editableOf(selected) && selected.source !== "assigned" && (
                      <li>
                        <button type="button" className="danger" onClick={() => (close(), remove(selected))}>
                          <Trash2 className="inline-icon" aria-hidden /> Naar de prullenbak
                        </button>
                      </li>
                    )}
                    <li className="muted tt-menu-note">
                      Gemaakt {noteDate(selected.createdAt)} · bewerkt {noteDate(liveTime[selected.id] ?? selected.updatedAt)}
                    </li>
                  </ul>
                )}
              </Popover>
              {wide && (
                <button type="button" className="btn ghost small tt-icon-btn tt-close" onClick={() => select(null)} aria-label="Sluiten" title="Sluiten (Esc)">
                  <X aria-hidden />
                </button>
              )}
            </div>
            <div className="tt-sheet">
              <NoteTitle
                key={`t-${selected.id}`}
                title={selectedTitle}
                editable={editableOf(selected)}
                done={selected.kind === "task" && selected.done}
                autoFocus={focusOnOpen.current === "title"}
                onSave={(title) =>
                  selected.source === "assigned"
                    ? void updateAssignedTask(selected.id, { title }).then(() => assigned?.reload(), () => showToast("Opslaan is niet gelukt.", { error: true }))
                    : apiOf(selected).updateRow(selected.id, { title })
                }
                onEnter={() => {
                  if (focusEditor.current) focusEditor.current();
                  else focusOnOpen.current = "body";
                }}
              />
              {noteError ? (
                <p className="db-error">{noteError}</p>
              ) : note && note.id === selected.id && who.current ? (
                <div className="tt-editor">
                  <EditorLoader
                    key={note.id}
                    pageId={note.id}
                    initialState={note.state}
                    editable={note.editable && editableOf(selected)}
                    userName={who.current.userName}
                    userId={who.current.userId}
                    compact
                    onDocChange={(doc, local) => onDocChange(note.id, doc, local)}
                    onReady={(focus) => {
                      focusEditor.current = focus;
                      if (focusOnOpen.current === "body") requestAnimationFrame(() => focus());
                      if (focusOnOpen.current !== "title") focusOnOpen.current = null;
                    }}
                  />
                </div>
              ) : (
                <EditorSkeleton />
              )}
            </div>
          </>
        )}
      </section>
      {menu && menuItem && (
        <NoteMenu
          key={menu.id + menu.x + menu.y}
          item={menuItem}
          anchor={{ x: menu.x, y: menu.y }}
          today={today}
          caps={{
            edit: editableOf(menuItem),
            dates: datesFor(menuItem),
            priority: menuItem.source !== "assigned",
            pin: menuItem.source === "notes" && editable && Boolean(pinProp || schemaEditable),
            lists: menuItem.source === "notes" && listProp ? options : null,
            remove: menuItem.source !== "assigned",
            focus: menuItem.kind === "task" && !menuItem.done,
          }}
          actions={{
            toggleDone: () => void toggleDone(menuItem),
            setDue: (day) => void setDue(menuItem, day),
            setPriority: (p) => void setPriority(menuItem, p),
            togglePin: () => void togglePin(menuItem),
            moveTo: (id) => moveToList(menuItem, id, true),
            openPage: () => router.push(`/p/${menuItem.id}`),
            copyLink: () =>
              void navigator.clipboard
                .writeText(`${window.location.origin}/notities?notitie=${menuItem.id}`)
                .then(() => showToast("Link gekopieerd"), () => showToast("Kopiëren is niet gelukt.", { error: true })),
            remove: () => remove(menuItem),
            focus: () => void startFocusOn(menuItem),
          }}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Kolommen breder of smaller slepen (lijsten | overzicht | notitie)
// ---------------------------------------------------------------------------------------------

type Which = "side" | "list" | "detail";
const LAYOUT_KEY = "homebase:notities:kolommen";
const DEFAULT_WIDTHS: Record<Which, number> = { side: 210, list: 340, detail: 420 };
const MIN: Record<Which, number> = { side: 150, list: 220, detail: 300 };
const MAX: Record<Which, number> = { side: 380, list: 720, detail: 900 };
/** Zoveel ruimte houdt de notitie (of bij Kolommen/Kalender het midden) altijd. */
const KEEP = 320;

function useColumnWidths(rootRef: React.RefObject<HTMLDivElement | null>) {
  const [widths, setWidths] = useState<Record<Which, number>>(DEFAULT_WIDTHS);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}") as Partial<Record<Which, number>>;
      setWidths((w) => ({ ...w, ...Object.fromEntries(Object.entries(saved).filter(([, v]) => typeof v === "number")) }));
    } catch {
      /* geen opslag beschikbaar */
    }
    const mq = window.matchMedia("(min-width: 900px)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  /** Binnen de grenzen, en zo dat er naast de kolommen nog genoeg ruimte overblijft. */
  const clamp = useCallback(
    (which: Which, value: number, current: Record<Which, number>) => {
      const total = rootRef.current?.getBoundingClientRect().width ?? 1400;
      const others = which === "side" ? current.list : which === "list" ? current.side : current.side;
      const room = Math.max(MIN[which], total - others - KEEP);
      return Math.round(Math.min(MAX[which], room, Math.max(MIN[which], value)));
    },
    [rootRef],
  );
  const set = useCallback(
    (which: Which, value: number, save = false) =>
      setWidths((w) => {
        const next = { ...w, [which]: clamp(which, value, w) };
        if (save)
          try {
            localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
          } catch {
            /* geen opslag beschikbaar */
          }
        return next;
      }),
    [clamp],
  );
  const columns = ({ sideOpen, wide, detailOpen }: { sideOpen: boolean; wide: boolean; detailOpen: boolean }) => {
    const side = sideOpen ? `${widths.side}px` : "0";
    return wide ? `${side} minmax(0, 1fr) ${detailOpen ? `${widths.detail}px` : "0"}` : `${side} ${widths.list}px minmax(0, 1fr)`;
  };
  return { widths, desktop, set, columns, reset: (which: Which) => set(which, DEFAULT_WIDTHS[which], true) };
}

/** Sleepbare scheidingslijn; ook met pijltjes (16 px per stap, met Shift 64) en dubbelklik voor de standaardbreedte. */
function ColumnHandle({ label, which, layout, left, right }: { label: string; which: Which; layout: ReturnType<typeof useColumnWidths>; left?: number; right?: number }) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dir = which === "detail" ? -1 : 1; // het notitiepaneel groeit naar links
  const value = layout.widths[which];
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={MIN[which]}
      aria-valuemax={MAX[which]}
      tabIndex={0}
      title={`${label}: slepen, of dubbelklikken voor de standaardbreedte`}
      className={"tt-resizer" + (dragging ? " dragging" : "")}
      style={right !== undefined ? { right: right - 4 } : { left: (left ?? 0) - 4 }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, w: value };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        layout.set(which, start.current.w + dir * (e.clientX - start.current.x));
      }}
      onPointerUp={(e) => {
        if (!start.current) return;
        layout.set(which, start.current.w + dir * (e.clientX - start.current.x), true);
        start.current = null;
        setDragging(false);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDragging(false);
      }}
      onDoubleClick={() => layout.reset(which)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          e.stopPropagation();
          layout.set(which, value + (e.key === "ArrowRight" ? step : -step) * dir, true);
        } else if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          layout.set(which, e.key === "Home" ? MIN[which] : MAX[which], true);
        }
      }}
    />
  );
}
