"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import { Columns3, CalendarDays, List as ListIcon, MoreHorizontal, Share2, SquareCheckBig } from "lucide-react";
import { addDays, firstOfType, newId, noteListProperty, notesViewOf, notePinProperty, PIN_PROPERTY_NAME, type DbSchema, type Option, type Property, type Props, type Row } from "@/lib/db-model";
import { isGedeeldeLijst, isGedeeldMetMij, LABELS_PROPERTY_NAME, noteLabelsProperty, PARENT_PROPERTY_NAME, noteParentProperty, subtasksByParent, noteCounts, dayLabel, dueColumns, dueDay, filterItems, listKind, noteDoneProperty, noteDueProperty, notePriorityProperty, notesItems, priorityOptions, priorityValue, PRIORITY_PROPERTY_NAME, REPEAT_PROPERTY_NAME, formatRepeat, noteRepeatProperty, notitieOpties, repeatLabel, type Priority, type Repeat, SMART_LISTS, ASSIGNED_LIST, CALENDAR_LIST, statusDueProperty as statusDue, SHARED_LIST, TODO_LIST, todoItems, KIND_BEHAVIOUR, type ItemKind, type ListView, type NoteItem, moveFolder, moveListOption, stepListOption, type ListMove } from "@/lib/notes-model";
import { parseLine, type Regel } from "@/lib/invoer-model";
import { dagTekst } from "@/lib/invoer-tekst";
import { metVervangt } from "@/lib/herinnering-tekst";
import { extractText } from "@/lib/yjs-text";
import type { PageLink } from "@/lib/page-links";
import { completeNoteTask, deleteDatabaseRow, myRemindersAction, openNote, restoreDatabaseRow, setReminderAction, undoCompleteNoteTask, updateAssignedTask, voegToeAanLijstAction } from "@/app/actions";
import { metLijst, verschilInLezers } from "@/lib/lijst-delen-model";
import { playSound, soundsEnabled, unlockAudio } from "@/lib/sounds";
import { setFocusTaskAction, startFocusAction } from "@/app/focus-actions";
import { isRunning } from "@/lib/focus-model";
import { runFocus, useFocusState } from "@/components/focus/focus-store";
import { prepareEditor } from "@/components/Preload";
import { showToast } from "@/components/Toast";
import { rememberUndo, showUndoToast, undoAndTell } from "@/components/UndoLayer";
import { combineSteps, type UndoStep } from "@/lib/undo-model";
import { Popover } from "../Popover";
import { DRAG, LabelIcon, LabelMenu, reminderLabel } from "../notes-parts";
import { LijstMenu } from "./LijstDelen";
import { t } from "@/lib/teksten";
import { isTeLaat, vandaagNl } from "@/lib/te-laat";
import { NOTES_COOKIE, serializeNotesPrefs, writeUiCookie } from "@/lib/ui-prefs";
import { DOOR_MIJ_GEDEELD, GEDEELD_MET_MIJ, notitieKolommen, notitieLijst, notitieTellers, notitiesIn, RECENT, RECENT_ALLES, recentSamen, staatInNotities, ZONDER_LIJST, zoekResultaten, type ZoekFilter } from "@/lib/notities-model";
import { noteFromTemplateAction } from "@/app/actions";
import { useNotitieZoeken } from "./useNotitieZoeken";

import { useLab } from "../../Labs";
import { useVegen } from "../../useVegen";
import { BEGIN_LIJST, meldNotitielijst } from "../../notitielijst";
import { useOpenPlek } from "../../open-plek";
import { CachedNote, KEY, NotesProps, PALETTE, PREVIEW, SORT_ORDER, Sort, Stored, TASK_FIELDS, VIEW_LABELS, Wanted, bytesToB64, isTyping, readStored, useColumnWidths } from "./shared";
import { NoteEntry, type EntryActions } from "./NoteEntry";
import { useCommando, useToetsScope } from "@/components/Toetsen";

type OpenedNote = CachedNote & { links?: PageLink[] };
const isShared = (i: NoteItem | null | undefined) => i?.source === "shared" || Boolean(i?.sharedWith?.length);
const previewOf = (doc: Y.Doc) => extractText(doc).replace(/\s+/g, " ").trim().slice(0, PREVIEW);
const namenlijst = new Intl.ListFormat("nl", { type: "conjunction" });
const titleOrder = new Intl.Collator("nl", { sensitivity: "base" });
/** Een onthouden lijst; van vóór 1.25 heette Postvak In "none" en hadden lijsten geen voorvoegsel. */
function knownList(list: string) {
  const known = /^(list|folder|label|gedeeld):/.test(list) || SMART_LISTS.some((x) => x.key === list) || list === TODO_LIST || list === CALENDAR_LIST;
  return list === "none" ? "inbox" : known ? list : `list:${list}`;
}
const sortsOf = (sorts: Record<string, string> | undefined): Record<string, Sort> =>
  Object.fromEntries(Object.entries(sorts ?? {}).filter((e): e is [string, Sort] => SORT_ORDER.includes(e[1] as Sort)));

/** Eigen sleep-type voor lijsten en mappen in de zijbalk. */
const LIST_DRAG = "application/x-homebase-lijst";

/**
 * De logica van Notities & taken (TickTickView): bronnen, filters, acties, toetsenbord en het cachen van notities.
 * De weergavedelen in deze map (zijbalk, lijst, detail, widget) krijgen alles via `ui`.
 */
export function useNotesController(props: NotesProps) {
  const { mode, api, databaseId, databaseTitle, schema, view, rows, editable, schemaEditable, previews, initialSelected, initialList } = props;
  const sources = useMemo(() => props.sources ?? [], [props.sources]);
  const assigned = props.assigned;
  const shared = props.shared;
  const itemLinks = props.itemLinks;
  /** Een eigen to-do (Notities of To Do) die bij een item op een bord kan horen (1.50). */
  const canLinkItem = (i: NoteItem) => Boolean(itemLinks) && i.kind === "task" && (i.source === "notes" || i.source === "todo") && editableOf(i);
  /** Een item dat niet in je eigen lijsten staat (toegewezen op een bord, of met je gedeeld): via de server. */
  const remote = useCallback((i: NoteItem) => i.source === "assigned" || i.source === "shared", []);
  const reloadRemote = (i: NoteItem) => (i.source === "shared" ? shared?.reload() : assigned?.reload());
  const srcOf = useCallback((i: NoteItem) => (i.source === "todo" ? sources.find((x) => x.listId === i.listId) : undefined), [sources]);
  const srcByList = (key: string) => sources.find((x) => x.listId === key);
  const full = mode === "full";
  /** Alleen notities (Labs-flag): een eigen indeling (notities-model.ts) op dezelfde gegevens; to-do's staan in Mijn werk. */
  const nieuw = Boolean(props.alleenNotities);
  const startLijst = nieuw ? RECENT : "all";
  const router = useRouter();
  const today = vandaagNl();
  const listProp = noteListProperty(schema, view);
  const pinProp = notePinProperty(schema);
  const options: Option[] = useMemo(() => listProp?.options ?? [], [listProp]);
  const folders = useMemo(() => listProp?.folders ?? [], [listProp]);
  // Labels (#35): de keuzes van het meerkeuzeveld Labels.
  const labelProp = noteLabelsProperty(schema);
  const labelOptions: Option[] = useMemo(() => labelProp?.options ?? [], [labelProp]);
  const fullHref = useCallback((noteId?: string) => `/notities?db=${databaseId}${noteId ? `&notitie=${noteId}` : ""}`, [databaseId]);

  // Wat je hier koos, komt bij het volle scherm uit een cookie: de server tekent meteen de goede lijst (NT-16, besluit 12).
  const alle = full ? (props.initialPrefs ?? null) : null;
  // Elk van de twee schermen onthoudt zijn eigen keuzes; die van het andere gaan ongewijzigd mee terug in de cookie.
  const prefs = nieuw ? (alle?.nieuw ?? null) : alle;
  const [list, setList] = useState<string>(() => initialList ?? (nieuw ? notitieLijst(prefs?.list) : prefs?.list ? knownList(prefs.list) : startLijst));
  const [sorts, setSorts] = useState<Record<string, Sort>>(() => sortsOf(prefs?.sorts));
  const [legacySort, setLegacySort] = useState<Sort | null>(null);
  const [views, setViews] = useState<Record<string, ListView>>(() => prefs?.views ?? {});
  const [closed, setClosed] = useState<string[]>(() => prefs?.closed ?? ["done-group"]);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelected ?? null);
  const [sideOpen, setSideOpen] = useState(() => alle?.side ?? true);
  const [query, setQuery] = useState("");
  const [newList, setNewList] = useState<{ kind: ItemKind | null; name: string } | null>(null);
  const newListRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; from: HTMLElement | null } | null>(null);
  const [justDone, setJustDone] = useState<Set<string>>(() => new Set());
  const [dropOver, setDropOver] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  // Lijsten en mappen slepen in de zijbalk (1.51): wat er gesleept wordt, en waar hij zou landen.
  const [listDrag, setListDrag] = useState<{ kind: "list" | "folder"; id: string } | null>(null);
  const [listDrop, setListDrop] = useState<{ key: string; place: "before" | "after" | "inside" } | null>(null);
  const [sound, setSound] = useState(true);
  const [note, setNote] = useState<(OpenedNote & { id: string }) | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [liveText, setLiveText] = useState<Record<string, string>>({});
  const [liveTime, setLiveTime] = useState<Record<string, string>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const layout = useColumnWidths(rootRef, sideOpen);
  const searchRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const focusEditor = useRef<(() => void) | null>(null);
  const focusOnOpen = useRef<{ id: string; target: "title" | "body"; mayFocus?: () => boolean } | null>(null);

  const opslagKey = KEY(databaseId) + (nieuw ? ":alleen-notities" : "");
  // --- Onthouden (per database, in deze browser) -------------------------------------------------------------
  const beginLijst = useRef(list);
  const gelezen = useRef<string | null>(null);
  useEffect(() => {
    // Eén keer per database: anders zet een tweede ronde (React in ontwikkeling) de lijst terug die je net koos.
    if (gelezen.current === `${databaseId}:${mode}`) return;
    gelezen.current = `${databaseId}:${mode}`;
    const s = readStored(opslagKey);
    // Met een cookie stond alles al goed; zonder (eerste keer, of in een pagina) nog uit deze browser.
    if (!prefs) {
      // Klikte je al op een lijst terwijl het scherm nog laadde, dan gaat die voor.
      if (s.list && !initialList) setList((nu) => (nu !== beginLijst.current ? nu : nieuw ? notitieLijst(s.list!) : knownList(s.list!)));
      if (s.sorts) setSorts(sortsOf(s.sorts));
      if (s.side === false) setSideOpen(false);
      if (s.views) setViews(s.views);
      if (s.closed) setClosed(s.closed);
    }
    if (s.sort && SORT_ORDER.includes(s.sort)) setLegacySort(s.sort);
    setSound(soundsEnabled());
    if (mode === "page" && s.selected && window.matchMedia("(min-width: 900px)").matches) setSelectedId(s.selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [databaseId, mode]);
  useEffect(() => {
    try {
      localStorage.setItem(opslagKey, JSON.stringify({ list, sort: legacySort ?? undefined, sorts, side: sideOpen, views, closed, selected: selectedId ?? undefined } satisfies Stored));
    } catch {
      /* geen opslag beschikbaar */
    }
    const keuzes = { list, views, closed, sorts };
    if (full) writeUiCookie(NOTES_COOKIE, serializeNotesPrefs(nieuw ? { ...alle, db: databaseId, side: sideOpen, nieuw: keuzes } : { db: databaseId, ...keuzes, side: sideOpen, ...(alle?.nieuw ? { nieuw: alle.nieuw } : {}) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `alle` is wat er bij het laden stond
  }, [opslagKey, nieuw, databaseId, full, list, legacySort, sorts, sideOpen, views, closed, selectedId]);
  const toggleClosed = (key: string) => setClosed((c) => (c.includes(key) ? c.filter((x) => x !== key) : [...c, key]));

  // --- De notitie in de URL (volle scherm) ---------------------------------------------------------------------
  const scrollingTo = useRef<string | null>(null);
  const select = useCallback(
    (id: string | null, byKey = false) => {
      scrollingTo.current = byKey ? id : null;
      if (byKey || focusOnOpen.current?.id !== id) focusOnOpen.current = null;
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

  // De zijbalk weet welke lijst open staat, en kan meteen wisselen naar Gedeeld (besluit 34).
  const eigen = full && Boolean(shared);
  useEffect(() => {
    if (!eigen) return;
    // De zijbalk kent één naam voor "Gedeeld met mij"; in Notities zonder taken heet die lijst intern anders.
    return meldNotitielijst(list === GEDEELD_MET_MIJ ? SHARED_LIST : list, (key) => {
      setList(key === BEGIN_LIJST ? startLijst : nieuw ? notitieLijst(key) : key);
      select(null);
    });
  }, [eigen, list, select, nieuw, startLijst]);

  // --- Persoonlijke herinneringen (R8): niet in de rijen, maar per persoon op de server ------------------------
  const [reminders, setReminders] = useState<Record<string, string>>(props.initialReminders?.byId ?? {});
  const remindersLoadedAt = useRef(props.initialReminders?.loadedAt);
  const loadReminders = useCallback((refresh?: NotesProps["refreshSources"]) => {
    void (refresh ? refresh() : myRemindersAction()).then(next => {
      if (!next) return;
      setReminders((prev) => Object.keys(prev).length === Object.keys(next).length &&
        Object.keys(next).every((key) => prev[key] === next[key]) ? prev : next);
    }, () => {});
  }, []);
  const { refreshSources } = props;
  useEffect(() => {
    // Bij terugnavigeren kan de pagina uit de browsercache komen. Lees dan opnieuw.
    if (!remindersLoadedAt.current || Math.abs(Date.now() - remindersLoadedAt.current) > 5_000) loadReminders();
  }, [loadReminders]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") loadReminders(refreshSources);
    };
    const t = setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refresh);
    };
  }, [loadReminders, refreshSources]);

  // --- Items uit beide bronnen ---------------------------------------------------------------------------------
  const items = useMemo(
    () =>
      [
        ...notesItems(schema, view, rows),
        ...sources.flatMap((x) => todoItems(x.schema, x.rows, x.listId, x.databaseId)),
        ...(assigned?.show ? assigned.items : []),
        ...(shared?.items ?? []),
      ].map((i) => metLijst({
        ...i,
        reminder: reminders[i.id] ?? null,
        ...(shared?.mine[i.id] ? { sharedWith: shared.mine[i.id], sharedPeople: shared.people?.[i.id] } : {}),
        ...(i.source === "notes" && shared?.makers[i.id] ? { maker: shared.makers[i.id] } : {}),
      }, shared?.mijnLijsten)),
    [schema, view, rows, sources, assigned, shared, reminders],
  );
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  /** Alleen notities: wat er op dit scherm staat (je eigen to-do's blijven bekend, voor subtaken en links). */
  const opScherm = useMemo(() => (nieuw ? items.filter(staatInNotities) : items), [nieuw, items]);
  // Subtaken (#36): per hoofdtaak, en de lijsten tellen alleen wat er los in staat.
  const subtasks = useMemo(() => subtasksByParent(items), [items]);
  const apiOf = (i: NoteItem) => srcOf(i)?.api ?? api;
  const editableOf = useCallback((i: NoteItem) => (i.source === "todo" ? Boolean(srcOf(i)?.editable) : remote(i) ? i.editable === true : editable), [srcOf, remote, editable]);
  const textOf = useCallback(
    (i: NoteItem) =>
      liveText[i.id] ??
      (i.source === "todo" ? sources.find((x) => x.listId === i.listId)?.previews : i.source === "assigned" ? assigned?.previews : i.source === "shared" ? shared?.previews : previews)?.[i.id] ??
      "",
    [liveText, previews, sources, assigned, shared],
  );
  const optionOf = useCallback((i: NoteItem) => (i.source === "notes" ? options.find((o) => o.id === i.listId) : undefined), [options]);
  const folderLists = useCallback((fid: string) => options.filter((o) => o.folder === fid).map((o) => o.id), [options]);

  useEffect(() => {
    if (list === ASSIGNED_LIST && assigned && !assigned.show) setList(startLijst);
  }, [list, assigned, startLijst]);
  const currentOption = list.startsWith("list:") ? options.find((o) => o.id === list.slice(5)) : undefined;
  const currentLabel = list.startsWith("label:") ? labelOptions.find((o) => o.id === list.slice(6)) : undefined;
  useEffect(() => {
    // Label weggehaald terwijl het open stond: terug naar Alles.
    if (list.startsWith("label:") && labelProp && !currentLabel) setList(startLijst);
  }, [list, labelProp, currentLabel, startLijst]);
  useEffect(() => {
    // Alleen notities: een onthouden lijst die weg is, of nu een takenlijst.
    if (nieuw && ((list.startsWith("list:") && (!currentOption || listKind(currentOption) === "task")) || (list.startsWith("folder:") && !folders.some((f) => f.id === list.slice(7))))) setList(RECENT);
  }, [nieuw, list, currentOption, folders]);
  // Hele lijsten van collega's (Labs lijsten-delen): als keuze, met hoeveel er open staat.
  const lijsten = useMemo(() => {
    const aantal = new Map<string, number>();
    for (const i of items) if (i.viaLijst && !i.done) aantal.set(i.viaLijst, (aantal.get(i.viaLijst) ?? 0) + 1);
    return (shared?.lijsten ?? []).map((l) => ({ ...l, aantal: aantal.get(l.key) ?? 0 }));
  }, [shared?.lijsten, items]);
  const gedeeldeLijst = isGedeeldeLijst(list) ? lijsten.find((l) => l.key === list) : undefined;
  useEffect(() => {
    // Delen is gestopt (of de lijst is weg) terwijl hij open stond, of een oude link: zeg het, en ga naar wat er wel is.
    if (!isGedeeldeLijst(list) || gedeeldeLijst) return;
    setList(!shared ? startLijst : nieuw ? GEDEELD_MET_MIJ : SHARED_LIST);
    if (shared) showToast(t("lijstDelen.wegOfTaken"));
  }, [list, gedeeldeLijst, shared, nieuw, startLijst]);
  // Een notitie van een collega die weg is terwijl je hem open had: niet stil sluiten.
  const opengehad = useRef<NoteItem | null>(null);
  const zelfWeg = useRef(new Set<string>());
  useEffect(() => {
    const nu = selectedId ? itemById.get(selectedId) : undefined;
    const was = opengehad.current;
    if (!nu && was && was.id === selectedId && was.source === "shared" && !zelfWeg.current.has(was.id)) {
      select(null);
      showToast(t("lijstDelen.notitieWeg", { titel: was.title || t("item.naamloos"), naam: was.owner?.name ?? "" }));
    }
    opengehad.current = nu ?? null;
  }, [selectedId, itemById, select]);
  const isStatusList = list === TODO_LIST || list === CALENDAR_LIST;
  const isTaskContext = isStatusList || list === ASSIGNED_LIST || list === "today" || list === "week" || (Boolean(currentOption) && listKind(currentOption) === "task");
  const singleList = Boolean(currentOption) || isStatusList || list === ASSIGNED_LIST;
  const gekozen: ListView = currentOption?.view ?? views[list] ?? "list";
  // Alleen notities: Lijst of Bord. Een lijst die op Kalender stond, is hier een lijst; bij één collega heeft een bord geen zin.
  const listView: ListView = isGedeeldeLijst(list) ? "list" : nieuw && (gekozen === "calendar" || list.startsWith("person:")) ? "list" : gekozen;
  const contextKind: ItemKind = isTaskContext ? "task" : "note";
  const behaviour = KIND_BEHAVIOUR[contextKind];
  const sort: Sort = sorts[list] ?? (contextKind === "note" ? legacySort : null) ?? behaviour.sort;
  const setSort = (s: Sort) => setSorts((x) => ({ ...x, [list]: s }));

  const paginas = shared?.paginas;
  const counts = useMemo(() => {
    if (!nieuw) return noteCounts(items, today, options);
    const n = notitieTellers(opScherm, options);
    return paginas?.length ? { ...n, [GEDEELD_MET_MIJ]: (n[GEDEELD_MET_MIJ] ?? 0) + paginas.length } : n;
  }, [nieuw, opScherm, paginas, items, today, options]);
  // Alleen notities: zoeken gaat door alles wat hier staat, ook door de hele tekst op de server.
  const zoek = useNotitieZoeken(query, nieuw);
  const [zoekFilter, setZoekFilter] = useState<ZoekFilter>({ label: null, collega: null });

  // De open notitie houdt zijn plek in de lijst zolang hij open is.
  const frozen = useRef<{ id: string; at: string } | null>(null);
  useEffect(() => {
    const i = selectedId ? itemById.get(selectedId) : undefined;
    frozen.current = i ? { id: i.id, at: frozen.current?.id === i.id ? frozen.current.at : i.updatedAt } : null;
  }, [selectedId, itemById]);

  const visibleItems = useMemo(() => {
    if (nieuw && query.trim()) return zoekResultaten(opScherm, query, textOf, zoek.hits, zoekFilter);
    const q = query.trim().toLowerCase();
    // Net afgevinkt: nog even op zijn plek (doorgestreept), zodat je ziet wat er gebeurde.
    const pool = justDone.size ? opScherm.map((i) => (justDone.has(i.id) && i.done ? { ...i, done: false } : i)) : opScherm;
    const base = nieuw ? notitiesIn(pool, list, folderLists) : filterItems(pool, list, today, folderLists);
    if (justDone.size) {
      for (const [index, item] of base.entries()) {
        if (justDone.has(item.id)) base[index] = itemById.get(item.id) ?? item;
      }
    }
    const found = q ? base.filter((i) => i.title.toLowerCase().includes(q) || textOf(i).toLowerCase().includes(q)) : base;
    const at = (i: NoteItem) => (frozen.current?.id === i.id ? frozen.current.at : i.updatedAt);
    const byDue = (a: NoteItem, b: NoteItem) => (a.due ?? "9999").localeCompare(b.due ?? "9999");
    const effective: Sort = list === "today" || list === "week" ? "due" : list === RECENT ? "updated" : sort;
    const byPriority = (a: NoteItem, b: NoteItem) => b.priority - a.priority;
    return found.sort((a, b) =>
      effective === "title"
        ? titleOrder.compare(a.title, b.title)
        : effective === "created"
          ? b.createdAt.localeCompare(a.createdAt)
          : effective === "due"
            ? (list === "today" || list === "week" ? byPriority(a, b) : 0) || byDue(a, b) || byPriority(a, b) || at(b).localeCompare(at(a))
            : effective === "priority"
              ? byPriority(a, b) || byDue(a, b) || at(b).localeCompare(at(a))
              : at(b).localeCompare(at(a)),
    );
  }, [nieuw, opScherm, zoek.hits, zoekFilter, list, today, folderLists, query, sort, textOf, justDone, itemById]);

  // Alleen notities: Recent begint kort, met de laatste notities en lijsten samen. "Alles tonen" geeft alle notities.
  const kort = nieuw && list === RECENT && listView === "list" && !query.trim() && !closed.includes(RECENT_ALLES);
  const recent = useMemo(() => (kort ? recentSamen(visibleItems) : null), [kort, visibleItems]);

  /** Groepen in de lijstweergave: vastgezet, per dag (Vandaag/7 dagen), open, voltooid. */
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: NoteItem[]; collapsible?: boolean }[] = [];
    if (list === "today" || list === "week") {
      const overdue = visibleItems.filter((i) => isTeLaat(i.due, today));
      if (overdue.length) out.push({ key: "overdue", label: "Te laat", items: overdue });
      const days = [...new Set(visibleItems.map((i) => dueDay(i.due)!).filter((d) => d >= today))].sort();
      for (const d of days) out.push({ key: d, label: dayLabel(d, today), items: visibleItems.filter((i) => dueDay(i.due) === d) });
      return out;
    }
    // Gedeeld (NT-5): eerst wat met jou gedeeld is, dan wat jij deelde. Eén betekenis van "gedeeld met mij".
    if (list === "shared") {
      const withMe = visibleItems.filter(isGedeeldMetMij);
      const byMe = visibleItems.filter((i) => !isGedeeldMetMij(i));
      if (withMe.length) out.push({ key: "shared-with-me", label: t("teller.gedeeldMetMij"), items: withMe });
      if (byMe.length) out.push({ key: "shared-by-me", label: t("teller.doorMijGedeeld"), items: byMe, collapsible: true });
      return out;
    }
    // Alleen notities: Recent en zoeken zijn één rij, het nieuwste of beste bovenaan.
    if (nieuw && (list === RECENT || query.trim())) {
      const rij = recent ? recent.flatMap((r) => (r.soort === "notitie" ? [r.item] : [])) : visibleItems;
      return rij.length ? [{ key: "rest", label: "", items: rij }] : [];
    }
    const pinned: NoteItem[] = [];
    const done: NoteItem[] = [];
    const rest: NoteItem[] = [];
    for (const item of visibleItems) {
      const completed = item.done && !justDone.has(item.id);
      if (list !== "pinned" && list !== "done" && item.pinned && !completed) pinned.push(item);
      else if ((singleList || nieuw) && item.kind === "task" && completed) done.push(item);
      else rest.push(item);
    }
    if (pinned.length) out.push({ key: "pinned-group", label: "Vastgezet", items: pinned, collapsible: true });
    if (rest.length) out.push({ key: "rest", label: pinned.length ? (isTaskContext ? t("notities.todoLijst") : t("notities.naam")) : "", items: rest });
    if (done.length) out.push({ key: "done-group", label: "Voltooid", items: done, collapsible: true });
    return out;
  }, [nieuw, query, recent, visibleItems, list, today, singleList, isTaskContext, justDone]);
  const ordered = useMemo(
    () => (listView === "list" ? groups.flatMap((g) => (g.collapsible && closed.includes(g.key) ? [] : g.items)) : visibleItems),
    [groups, closed, listView, visibleItems],
  );
  const selected = selectedId ? (itemById.get(selectedId) ?? null) : null;

  // --- Notities openen: bewaren in de browser en de buren alvast ophalen ------------------------------------
  const cache = useRef(new Map<string, CachedNote>());
  const inflight = useRef(new Map<string, Promise<OpenedNote>>());
  const who = useRef<{ userName: string; userId: string } | null>(null);
  const changeTimer = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; editedAt?: string; flush: () => void }>());
  const load = useCallback((id: string, withLinks = false, refresh = false): Promise<OpenedNote> => {
    const hit = cache.current.get(id);
    if (!refresh && hit && who.current) return Promise.resolve(hit);
    const busy = inflight.current.get(id);
    if (busy) return busy;
    const p = openNote(id, withLinks, refresh)
      .then((n) => {
        who.current = { userName: n.userName, userId: n.userId };
        if (refresh) {
          // Open gedeelde notities met de actuele tekst en rechten. Voeg eigen wijzigingen die nog
          // onderweg kunnen zijn samen via Yjs, zodat ook de verwijderingen van de ander blijven gelden.
          const local = cache.current.get(id);
          let state = n.state;
          if (n.editable && local?.state && !local.updatedAt && local.state !== n.state) {
            const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
            state = n.state ? bytesToB64(Y.mergeUpdates([decode(n.state), decode(local.state)])) : local.state;
          }
          cache.current.set(id, { state, editable: n.editable, updatedAt: state === n.state ? n.updatedAt : undefined });
        } else if (!cache.current.has(id)) {
          cache.current.set(id, { state: n.state, editable: n.editable, updatedAt: n.updatedAt });
        }
        // Koppelingen kunnen intussen gewijzigd zijn. Gebruik ze alleen bij deze opening.
        const doc = cache.current.get(id)!;
        return n.links ? { ...doc, links: n.links } : doc;
      })
      .finally(() => inflight.current.delete(id));
    inflight.current.set(id, p);
    return p;
  }, []);
  // Een snelle beweging langs twintig titels mag geen wachtrij van twintig serveracties opleveren.
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPrefetch = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);
  const prefetch = useCallback((id: string) => {
    cancelPrefetch();
    if (cache.current.has(id) || isShared(itemById.get(id))) return;
    hoverTimer.current = setTimeout(() => {
      if (document.visibilityState === "visible") void load(id).catch(() => {});
    }, 140);
  }, [cancelPrefetch, load, itemById]);
  useEffect(() => cancelPrefetch, [cancelPrefetch]);

  useEffect(() => {
    focusEditor.current = null;
    if (!selectedId || mode === "widget") {
      setNote(null);
      return;
    }
    cancelPrefetch();
    prepareEditor();
    let cancelled = false;
    setNoteError(null);
    const show = () => {
      const refresh = isShared(selected);
      const hit = !refresh && cache.current.get(selectedId);
      if (hit && who.current) setNote({ id: selectedId, ...hit });
      else {
        setNote(null);
        load(selectedId, !!selected && (selected.source !== "shared" || editableOf(selected)), refresh).then(
          (n) => !cancelled && setNote({ id: selectedId, ...n }),
          () => !cancelled && setNoteError(t("notities.openenFout")),
        );
      }
    };
    // Bij ingedrukt houden van een pijl kan de selectie tientallen notities per seconde
    // passeren. Laat de titel meelopen en open alleen de editor waar je stopt.
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (scrollingTo.current === selectedId) timer = setTimeout(show, 50);
    else show();
    const i = ordered.findIndex((r) => r.id === selectedId);
    const neighbours = setTimeout(() => {
      if (i < 0 || document.visibilityState !== "visible") return;
      for (const r of [ordered[i + 1], ordered[i - 1]]) if (r && !isShared(r)) void load(r.id).catch(() => {});
    }, 250);
    return () => {
      clearTimeout(timer);
      clearTimeout(neighbours);
      cancelled = true;
      // Bij snel terugklikken moet de cache ook de laatste 250 ms bevatten.
      changeTimer.current.get(selectedId)?.flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, mode, load, cancelPrefetch]);

  // De titel pakt de focus bij het plaatsen van het veld, de editor pas na het laden.
  useEffect(() => {
    if (focusOnOpen.current?.target === "title" && focusOnOpen.current.id === selectedId) focusOnOpen.current = null;
  }, [selectedId]);

  // Wat er in de editor gebeurt: de bewaarde versie bijwerken en de lijst live laten meelopen.
  // Per notitie een eigen timer: wissel je snel van notitie, dan moet de laatste stand van de vorige nog bewaard
  // worden (anders opende hij later met oude tekst).
  const updatePreview = useCallback((id: string, doc: Y.Doc) => {
    const text = previewOf(doc);
    setLiveText((t) => (t[id] === text ? t : { ...t, [id]: text }));
  }, []);
  const onDocChange = useCallback((id: string, doc: Y.Doc, local: boolean) => {
    // Werk tijd en voorbeeld na het typen bij. De precieze tijd ververst ook koppelingen
    // als er binnen dezelfde minuut een tweede @-verwijzing wordt toegevoegd.
    const pending = changeTimer.current.get(id);
    const editedAt = local ? new Date().toISOString() : pending?.editedAt;
    clearTimeout(pending?.timer);
    const flush = () => {
      clearTimeout(timer);
      changeTimer.current.delete(id);
      if (editedAt) setLiveTime((previous) => ({ ...previous, [id]: editedAt }));
      const prev = cache.current.get(id);
      cache.current.set(id, { state: bytesToB64(Y.encodeStateAsUpdate(doc)), editable: prev?.editable ?? true });
      updatePreview(id, doc);
    };
    const timer = setTimeout(flush, 250);
    changeTimer.current.set(id, { timer, editedAt, flush });
  }, [updatePreview]);

  // --- Velden die pas nodig zijn als je ze gebruikt (Vastgezet, Deadline, Klaar) ------------------------------
  /** target: "notes" of de lijst van een extra bron (TODO_LIST, CALENDAR_LIST). */
  const ensureFields = async (wanted: Wanted[], target: string = "notes"): Promise<DbSchema | null> => {
    const extra = target !== "notes" ? srcByList(target) : undefined;
    const src = extra ? { schema: extra.schema, api: extra.api, editable: extra.schemaEditable } : { schema, api, editable: schemaEditable };
    const missing = (s: DbSchema) => wanted.filter((w) => !s.properties.some((p) => p.type === w.type && p.name.trim().toLowerCase() === w.name.toLowerCase()));
    if (!missing(src.schema).length) return src.schema;
    if (!src.editable) {
      showToast("Je mag de kolommen van dit bord niet aanpassen, dus dit kan hier niet.", { error: true });
      return null;
    }
    const created = missing(src.schema).map((w) => ({ id: newId("p"), name: w.name, type: w.type, ...(w.options ? { options: w.options } : {}), ...(w.relation ? { relation: w.relation } : {}), ...(w.subitems ? { subitems: true } : {}) }));
    const add = (s: DbSchema): DbSchema => ({ ...s, properties: [...s.properties, ...created.filter((c) => missing(s).some((m) => m.name === c.name))] });
    const r = await src.api.saveSchema(add(src.schema), { apply: add, noUndo: true });
    return r?.ok ? r.schema : null;
  };
  const priorityField = (): Wanted => ({ name: PRIORITY_PROPERTY_NAME, type: "select", options: priorityOptions(() => newId("o")) });
  const REPEAT_FIELD: Wanted = { name: REPEAT_PROPERTY_NAME, type: "text" };

  /** Herhaling zetten; zonder deadline begint hij vandaag. */
  /**
   * Een wijziging aan items als één stap op de app-brede stapel (F3, NT-11): Ctrl+Z en de knop in een melding. Notities
   * zet niet elke wijziging vanzelf op de stapel (geen `undoAll`); dit doet het voor een losse handeling. Terugdraaien
   * vergelijkt met wat er nu staat (de conflictregel) en kan dus alleen zolang Notities open is.
   */
  const asStep = (label: string, change: (undo: UndoStep[]) => void): string | null => {
    const parts: UndoStep[] = [];
    change(parts);
    return parts.length ? rememberUndo({ ...combineSteps("", label, parts), needsScope: true }) : null;
  };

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
  /** Deadline zetten; één stap op de stapel. Geeft het id van de stap (voor een melding), of null op een bord of gedeeld. */
  const setDue = async (i: NoteItem, day: string | null): Promise<string | null> => {
    if (remote(i)) {
      try {
        await updateAssignedTask(i.id, { deadline: day });
        await reloadRemote(i);
      } catch {
        showToast(i.source === "shared" ? t("notities.verzettenGedeeld") : t("notities.verzettenFout"), { error: true });
      }
      return null;
    }
    const label = t("ongedaan.datum", { titel: i.title || t("item.naamloos") });
    const src = srcOf(i);
    if (src) {
      const date = statusDue(src.schema);
      return date ? asStep(label, (undo) => void src.api.updateRow(i.id, { props: { [date.id]: day ? { start: day } : null } }, { undo })) : null;
    }
    const s = await ensureFields(TASK_FIELDS);
    const due = s && noteDueProperty(s);
    return due ? asStep(label, (undo) => void api.updateRow(i.id, { props: { [due.id]: day ? { start: day } : null } }, { undo })) : null;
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
    // Ook met Ctrl+Z terug (de app-brede stapel, src/lib/undo-stack.ts), waar je ook bent.
    const stepId = rememberUndo({
      label: t("ongedaan.afgevinkt", { titel: i.title || "Naamloos" }),
      scope: "notities",
      run: async () => {
        linger(i.id, false);
        await undo();
      },
    });
    showToast(extra ? `${t("notities.afgevinkt")} · ${extra}` : t("notities.afgevinkt"), {
      success: true,
      action: { label: t("ongedaan"), icon: "undo", run: () => void undoAndTell(stepId) },
    });
  };

  const toggleDone = async (i: NoteItem) => {
    // Herhalende taak of taak van een bord: via de server (die schuift de deadline door en bewaart een afgevinkt
    // exemplaar, of zet de status op Klaar).
    if (!i.done && (i.repeat || remote(i))) {
      const reload = () => (remote(i) ? reloadRemote(i) : apiOf(i).reload(true));
      try {
        const r = await completeNoteTask(i.id);
        await reload();
        // Een herinnering schuift mee met de deadline.
        if (r.next) loadReminders();
        const extra = r.next ? `volgende keer ${dayLabel(r.next.slice(0, 10), today).toLowerCase()}` : i.source === "assigned" ? `op ${i.tag?.name ?? "het bord"} nu Klaar` : undefined;
        celebrate(i, async () => {
          await undoCompleteNoteTask(i.id, {
            ...r.undo,
            ...(r.undo.due !== undefined ? { due: r.undo.due?.slice(0, 16) ?? null } : {}),
            ...(r.undo.reminder !== undefined ? { reminder: r.undo.reminder?.slice(0, 16) ?? null } : {}),
          });
          await reload();
          loadReminders();
        }, extra);
      } catch {
        showToast("Afvinken is niet gelukt. Probeer het opnieuw.", { error: true });
      }
      return;
    }
    // Weer openzetten van een gedeeld item: ook via de server.
    if (remote(i)) {
      try {
        await undoCompleteNoteTask(i.id, {});
        await reloadRemote(i);
      } catch {
        showToast("Openzetten is niet gelukt. Probeer het opnieuw.", { error: true });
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

  /** Vastzetten of losmaken; één stap op de stapel. Geeft het id van de stap (voor een melding). */
  const togglePin = async (i: NoteItem): Promise<string | null> => {
    if (i.source !== "notes") return null;
    const s = await ensureFields([{ name: PIN_PROPERTY_NAME, type: "checkbox" }]);
    const pin = s && notePinProperty(s);
    if (!pin) return null;
    const titel = i.title || t("item.naamloos");
    return asStep(i.pinned ? t("ongedaan2.notities.weerVast", { titel }) : t("ongedaan2.notities.weerLos", { titel }), (undo) => void api.updateRow(i.id, { props: { [pin.id]: !i.pinned } }, { undo }));
  };

  // --- Labels (#35) ---------------------------------------------------------------------------------------------
  const LABEL_FIELD: Wanted = { name: LABELS_PROPERTY_NAME, type: "multiSelect", options: [] };
  /** Labels op naam: bestaande op naam, nieuwe komen er in één keer bij. Geeft de optie-id's (in volgorde). */
  const labelsByName = async (names: string[]): Promise<string[]> => {
    const clean = [...new Set(names.map((n) => n.trim().replace(/^#/, "").slice(0, 40)).filter(Boolean))];
    if (!clean.length) return [];
    const s = await ensureFields([LABEL_FIELD]);
    const prop = s && noteLabelsProperty(s);
    if (!s || !prop) return [];
    const find = (opts: Option[], n: string) => opts.find((o) => o.name.toLowerCase() === n.toLowerCase());
    const added: Option[] = [];
    for (const n of clean) if (!find(prop.options ?? [], n)) added.push({ id: newId("o"), name: n, color: PALETTE[((prop.options?.length ?? 0) + added.length) % PALETTE.length] });
    if (added.length) {
      if (!schemaEditable) {
        showToast("Je mag hier geen nieuwe labels maken.", { error: true });
        return clean.map((n) => find(prop.options ?? [], n)?.id).filter((x): x is string => Boolean(x));
      }
      const apply = (x: DbSchema): DbSchema => ({ ...x, properties: x.properties.map((p) => (p.id === prop.id ? { ...p, options: [...(p.options ?? []), ...added] } : p)) });
      const r = await api.saveSchema(apply(s), { apply, noUndo: true });
      if (!r?.ok) return [];
    }
    const all = [...(prop.options ?? []), ...added];
    return clean.map((n) => find(all, n)!.id);
  };
  const setLabels = async (i: NoteItem, ids: string[]): Promise<string | null> => {
    if (i.source !== "notes") return (showToast(t("labels.alleenNotities")), null);
    const s = await ensureFields([LABEL_FIELD]);
    const prop = s && noteLabelsProperty(s);
    return !prop ? null : asStep(t("ongedaan2.notities.labels", { titel: i.title || t("item.naamloos") }), (undo) => void api.updateRow(i.id, { props: { [prop.id]: ids } }, { undo }));
  };
  const toggleLabel = (i: NoteItem, id: string) => {
    const now = i.labels ?? [];
    return setLabels(i, now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  };
  const addNewLabel = async (i: NoteItem, name: string) => {
    const [id] = await labelsByName([name]);
    if (id && !(i.labels ?? []).includes(id)) await setLabels(i, [...(i.labels ?? []), id]);
  };
  /** Geeft het id van de stap voor Ongedaan maken (voor de knop in de melding). */
  const saveLabelProp = (change: (p: Property) => Property, undoLabel = "Labels teruggezet"): string | null => {
    if (!labelProp) return null;
    const apply = (s: DbSchema): DbSchema => ({ ...s, properties: s.properties.map((p) => (p.id === labelProp.id ? change(p) : p)) });
    return api.batch(null, () => void api.saveSchema(apply(schema), { apply, undoLabel })).stepId;
  };
  const patchLabel = (o: Option, patch: Partial<Option>) => saveLabelProp((p) => ({ ...p, options: (p.options ?? []).map((x) => (x.id === o.id ? { ...x, ...patch } : x)) }));
  const deleteLabel = (o: Option) => {
    const stepId = saveLabelProp((p) => ({ ...p, options: (p.options ?? []).filter((x) => x.id !== o.id) }));
    if (list === `label:${o.id}`) setList(startLijst);
    showUndoToast(t("labels.verwijderd", { naam: o.name }), stepId);
  };
  const labelMenu = (o: Option) =>
    schemaEditable ? (
      <Popover label={t("labels.aanpassen", { naam: o.name })} trigger={<MoreHorizontal aria-hidden />} triggerClassName="tt-list-menu" width={250}>
        {(close) => <LabelMenu label={o} onChange={(patch) => patchLabel(o, patch)} onDelete={() => (deleteLabel(o), close())} />}
      </Popover>
    ) : undefined;
  const labelIcon = (o: Option) => <LabelIcon color={o.color} />;

  const setPriority = async (i: NoteItem, level: Priority) => {
    const s = await ensureFields([priorityField()], i.source === "todo" ? i.listId! : "notes");
    const prop = s && notePriorityProperty(s);
    if (prop) asStep(t("ongedaan2.notities.prioriteit", { titel: i.title || t("item.naamloos") }), (undo) => void apiOf(i).updateRow(i.id, { props: { [prop.id]: priorityValue(prop, level) } }, { undo }));
  };

  /** Je eigen herinnering (R8): alleen jij krijgt hem, ook op een item van een bord. */
  const setReminder = async (i: NoteItem, value: string | null) => {
    const before = reminders[i.id] ?? null;
    setReminders((cur) => {
      const next = { ...cur };
      if (value) next[i.id] = value.slice(0, 16);
      else delete next[i.id];
      return next;
    });
    try {
      await setReminderAction(i.id, value ? value.slice(0, 16) : null);
      if (value) showToast(metVervangt(t("item.herinneringBevestigd", { wanneer: reminderLabel(value, today).toLowerCase() }), [before], value.slice(0, 16), today));
    } catch {
      setReminders((cur) => {
        const next = { ...cur };
        if (before) next[i.id] = before;
        else delete next[i.id];
        return next;
      });
      showToast("De herinnering kon niet worden opgeslagen. Probeer het opnieuw.", { error: true });
    }
  };

  const labDelen = useLab("lijsten-delen");
  /** Met wie je een eigen lijst deelt (namen), of undefined. */
  const deelNamen = (optionId: string) => {
    const met = shared?.mijnLijsten[optionId];
    return met?.length ? namenlijst.format(met.map((p) => p.name)) : undefined;
  };
  /** Kan deze lijst gedeeld worden (of is hij het al: dan blijft stoppen mogelijk, ook als de functie uit staat)? */
  const kanDelen = (o: Option) => Boolean(shared) && schemaEditable && (Boolean(deelNamen(o.id)) || (labDelen && listKind(o) === "note"));
  const naDelen = () => void shared?.reload();
  /** Wie er door verplaatsen meer of minder meeleest, als zin. */
  const lezersZin = (i: NoteItem, naar: string | null) => {
    const { erbij, eraf } = verschilInLezers(shared?.mijnLijsten, i.listId, naar, shared?.people?.[i.id]);
    if (erbij.length) return t(erbij.length > 1 ? "lijstDelen.erbijMeer" : "lijstDelen.erbij", { namen: namenlijst.format(erbij) });
    if (eraf.length) return t(eraf.length > 1 ? "lijstDelen.erafMeer" : "lijstDelen.eraf", { namen: namenlijst.format(eraf) });
    return null;
  };

  const moveToList = (i: NoteItem, optionId: string | null, feedback = false) => {
    if (i.source !== "notes" || !listProp || i.listId === optionId) return;
    // De subtaken gaan mee naar de nieuwe lijst; samen één stap (ook bij slepen, dan zonder melding).
    const kids = subtasks.get(i.id) ?? [];
    const lezers = lezersZin(i, optionId);
    const stepId = asStep(t("ongedaan2.notities.terugInLijst", { titel: i.title || t("item.naamloos") }), (undo) => {
      void api.updateRow(i.id, { props: { [listProp.id]: optionId } }, { undo });
      for (const k of kids) void api.updateRow(k.id, { props: { [listProp.id]: optionId } }, { undo });
    });
    // Leest er door het verplaatsen iemand anders mee, dan zeggen we dat altijd, ook zonder verdere melding.
    if (!feedback) return void (lezers && showUndoToast(lezers, stepId));
    const target = optionId ? options.find((o) => o.id === optionId) : null;
    // Het type volgt de lijst: van een notitielijst naar een takenlijst wordt het een to-do (en andersom).
    const kindNow = i.done ? "task" : target ? listKind(target) : i.due ? "task" : "note";
    const lijst = target?.name || t("item.naamloos");
    const text =
      nieuw && !target ? t(kindNow === "task" ? "notities2.wordtTodo" : "notities2.naarZonder")
      : kindNow === i.kind
        ? target ? t("ongedaan2.notities.naarLijst", { lijst }) : t("ongedaan2.notities.naarPostvak")
        : kindNow === "task"
          ? target ? t("ongedaan2.notities.nuToDo", { lijst }) : t("ongedaan2.notities.postvakNuToDo")
          : target ? t("ongedaan2.notities.nuNotitie", { lijst }) : t("ongedaan2.notities.postvakNuNotitie");
    showUndoToast(lezers ? `${text}. ${lezers}` : text, stepId);
  };

  // --- Subtaken (#36) -------------------------------------------------------------------------------------------
  /** Kan dit item subtaken krijgen? Alleen je eigen notities en to-do's, en niet als het zelf een subtaak is. */
  const canHaveSubtasks = (i: NoteItem) => i.source === "notes" && editableOf(i) && !(i.parentId && itemById.has(i.parentId));
  const addSubtask = async (parent: NoteItem, invoer: string | Regel) => {
    if (!canHaveSubtasks(parent)) return;
    const regel = typeof invoer === "string" ? parseLine(invoer.trim(), { vandaag: today }) : invoer;
    if (!regel.titel) return;
    const s = await ensureFields([{ name: PARENT_PROPERTY_NAME, type: "relation", relation: { databaseId }, subitems: true }, ...TASK_FIELDS]);
    const pp = s && noteParentProperty(s);
    if (!s || !pp) return;
    const p: Props = { [pp.id]: [parent.id] };
    const lp = noteListProperty(s, notesViewOf(s));
    if (lp && parent.listId) p[lp.id] = parent.listId;
    const due = noteDueProperty(s);
    if (regel.deadline && due) p[due.id] = { start: regel.deadline };
    const row = await api.addRow({ title: regel.titel, props: p });
    if (row && regel.prioriteit) {
      const ps = await ensureFields([priorityField()]);
      const prop = ps && notePriorityProperty(ps);
      if (prop) await api.updateRow(row.id, { props: { [prop.id]: priorityValue(prop, regel.prioriteit) } });
    }
    if (row && regel.herhaling) {
      const rs = await ensureFields([REPEAT_FIELD]);
      const prop = rs && noteRepeatProperty(rs);
      if (prop) await api.updateRow(row.id, { props: { [prop.id]: formatRepeat(regel.herhaling) } });
    }
    if (row) cache.current.set(row.id, { state: null, editable: true });
    if (regel.deadline) showToast(`Deadline: ${dagTekst(regel.deadline, today)}`);
  };
  /** Een subtaak weer een gewone taak maken. */
  const detachSubtask = async (i: NoteItem) => {
    const pp = noteParentProperty(schema);
    if (!pp || i.source !== "notes") return;
    const stepId = asStep(t("ongedaan2.notities.weerSubtaak", { titel: i.title || t("item.naamloos") }), (undo) => void api.updateRow(i.id, { props: { [pp.id]: [] } }, { undo }));
    showUndoToast(t("subtaken.losGemaakt", { titel: i.title || t("item.naamloos") }), stepId);
  };

  /** Naar de prullenbak mag je eigen werk; uit de lijst van een collega alleen wat je er zelf in zette. */
  const magWeg = (i: NoteItem) => i.source === "notes" || i.source === "todo" || Boolean(i.zelfToegevoegd);
  const remove = (i: NoteItem) => {
    if (!magWeg(i)) return;
    const idx = ordered.findIndex((r) => r.id === i.id);
    const next = ordered[idx + 1] ?? ordered[idx - 1] ?? null;
    if (i.source === "shared") {
      zelfWeg.current.add(i.id);
      select(next && next.id !== i.id && window.matchMedia("(min-width: 900px)").matches ? next.id : null);
      void deleteDatabaseRow(i.id).then(async () => {
        const stepId = rememberUndo({ label: t("lijstDelen.terug", { titel: i.title || t("item.naamloos") }), run: async () => {
          await restoreDatabaseRow(i.id);
          zelfWeg.current.delete(i.id);
          await shared?.reload();
        } });
        await shared?.reload();
        showUndoToast(`"${i.title || t("item.naamloos")}" staat in de prullenbak`, stepId);
      }, () => {
        zelfWeg.current.delete(i.id);
        showToast(t("lijstDelen.wegFout"), { error: true });
      });
      return;
    }
    const a = apiOf(i);
    const { stepId } = a.batch(null, () => void a.removeRow(i.id));
    select(next && next.id !== i.id && window.matchMedia("(min-width: 900px)").matches ? next.id : null);
    showUndoToast(`"${i.title || "Naamloos"}" staat in de prullenbak`, stepId);
  };

  const creating = useRef(false);
  /** Een notitie in de lijst van een collega (Labs lijsten-delen). `focus` als bij create; false als het niet lukte. */
  const voegToe = async (titel: string, focus: "title" | "stay" | { openBody: () => boolean }, sjabloon?: string) => {
    if (creating.current || !gedeeldeLijst || gedeeldeLijst.level !== "edit") return false;
    creating.current = true;
    try {
      const r = await voegToeAanLijstAction(gedeeldeLijst.key, titel, sjabloon).catch(() => null);
      if (!r?.ok) {
        // De invoerregel meldt een fout zelf, met Opnieuw. Mag het niet meer, dan ververst dit de lijst.
        void shared?.reload();
        if (typeof focus !== "object") showToast(r?.error ?? t("lijstDelen.toevoegFout"), { error: true });
        return false;
      }
      await shared?.reload();
      rememberUndo({ label: t("lijstDelen.toevoegenTerug", { titel: titel || t("item.naamloos") }), run: async () => {
        zelfWeg.current.add(r.id);
        await deleteDatabaseRow(r.id);
        await shared?.reload();
      } });
      if (nieuw && query) setQuery("");
      if (typeof focus !== "object" || focus.openBody()) {
        focusOnOpen.current = focus === "title" && !sjabloon ? { id: r.id, target: "title" }
          : { id: r.id, target: "body", mayFocus: typeof focus === "object" ? focus.openBody : undefined };
        select(r.id);
      }
      return true;
    } finally {
      creating.current = false;
    }
  };
  /**
   * Nieuw item in de lijst die open staat. De titel herkent datums ("morgen", "vrijdag", "op vr", "3-12", "12 dec") en
   * prioriteit ("!hoog", "!!") met dezelfde ontleding als overal (NT-1): een datum maakt het een to-do, ook in Alles en
   * Postvak In. Alleen in een notitielijst blijft de tekst zoals je hem typt, want daar blijft het een notitie.
   */
  const create = async (invoer: string | Regel, focus: "title" | "stay" | { openBody: () => boolean }, explicitDay?: string | null) => {
    if (isGedeeldeLijst(list)) return voegToe(typeof invoer === "string" ? invoer : invoer.titel, focus);
    // In Alles en Postvak In zet je dingen snel achter elkaar neer, en een datum maakt er een to-do van: dan blijft de
    // cursor in de invoer. In een notitielijst (en in Notities zonder to-do's) schrijf je meteen door in de notitie.
    if (!nieuw && mode !== "widget" && typeof focus === "object" && (list === "all" || list === "inbox" || (typeof invoer !== "string" && invoer.deadline))) focus = "stay";
    if (creating.current) return false;
    const toTodo = isStatusList ? (srcByList(list) ?? null) : null;
    if (toTodo ? !toTodo.editable : !editable) return false;
    creating.current = true;
    try {
      // Labels (#label) eerst, alleen in je Notities; dan herhaling ("elke maandag", "elke werkdag", …), dan datum en
      // prioriteit uit wat overblijft.
      // De invoerregel stuurt wat zijn chips lieten zien (F5); een kale titel lezen we hier op dezelfde manier.
      const regel = typeof invoer === "string" ? parseLine(invoer, { vandaag: today }, notitieOpties({ currentOption, isStatusList, isTaskContext, alleenNotities: nieuw })) : invoer;
      const day = explicitDay ?? regel.deadline ?? (list === "today" || list === "week" ? today : null);
      let row: Row | undefined;
      if (toTodo) {
        const date = statusDue(toTodo.schema);
        row = await toTodo.api.addRow({ title: regel.titel, props: date && day ? { [date.id]: { start: day } } : {} });
      } else {
        const p: Props = {};
        let s: DbSchema | null = schema;
        if (day || (currentOption && listKind(currentOption) === "task")) s = await ensureFields(TASK_FIELDS);
        if (!s) return false;
        const due = noteDueProperty(s);
        if (day && due) p[due.id] = { start: day };
        if (listProp && currentOption) p[listProp.id] = currentOption.id;
        if (list === "pinned") {
          const ps = await ensureFields([{ name: PIN_PROPERTY_NAME, type: "checkbox" }]);
          const pin = ps && notePinProperty(ps);
          if (pin) p[pin.id] = true;
        }
        // In een label (of met #label): het item krijgt die labels.
        const labelIds = [...(currentLabel ? [currentLabel.id] : []), ...(await labelsByName(regel.labels))];
        if (labelIds.length) {
          const ls = await ensureFields([LABEL_FIELD]);
          const lp = ls && noteLabelsProperty(ls);
          if (lp) p[lp.id] = [...new Set(labelIds)];
        }
        row = await api.addRow({ title: regel.titel, props: p });
      }
      if (!row) return false;
      if (regel.prioriteit) {
        const target = toTodo ? toTodo.listId : "notes";
        const ps = await ensureFields([priorityField()], target);
        const prop = ps && notePriorityProperty(ps);
        if (prop) await (toTodo ? toTodo.api : api).updateRow(row.id, { props: { [prop.id]: priorityValue(prop, regel.prioriteit) } });
      }
      if (regel.herhaling) {
        const target = toTodo ? toTodo.listId : "notes";
        const rs = await ensureFields([REPEAT_FIELD], target);
        const prop = rs && noteRepeatProperty(rs);
        if (prop) await (toTodo ? toTodo.api : api).updateRow(row.id, { props: { [prop.id]: formatRepeat(regel.herhaling) } });
      }
      cache.current.set(row.id, { state: null, editable: true });
      openNieuw();
      // "stay": een taak snel erbij zetten en in het invoerveld blijven voor de volgende (zoals in TickTick).
      if (focus === "stay" && mode !== "widget") {
        const id = row.id;
        setTimeout(() => listRef.current?.querySelector<HTMLElement>(`[data-note="${id}"]`)?.scrollIntoView({ block: "nearest" }), 60);
      } else if (typeof focus !== "object" || focus.openBody()) {
        focusOnOpen.current = focus === "title" ? { id: row.id, target: "title" }
          : { id: row.id, target: "body", mayFocus: typeof focus === "object" ? focus.openBody : undefined };
        if (mode === "widget") router.push(fullHref(row.id));
        else select(row.id);
      }
      if (regel.herhaling && regel.deadline) showToast(`${repeatLabel(regel.herhaling, regel.deadline)}, eerste keer ${dagTekst(regel.deadline, today)}`);
      else if (regel.deadline) showToast(`Deadline: ${dagTekst(regel.deadline, today)}`);
      return true;
    } finally {
      creating.current = false;
    }
  };

  /**
   * Een nieuwe notitie uit een sjabloon (Notulen, Briefing, Brainstorm of een eigen sjabloon), in de lijst en met het
   * label dat open staat. De server zet de tekst erin; daarna opent hij met de cursor in de tekst.
   */
  const createFromTemplate = async (template: string) => {
    if (isGedeeldeLijst(list)) return void (await voegToe("", "title", template));
    if (creating.current || !editable) return;
    creating.current = true;
    try {
      const props: Props = {};
      if (listProp && currentOption) props[listProp.id] = currentOption.id;
      if (labelProp && currentLabel) props[labelProp.id] = [currentLabel.id];
      if (pinProp && list === "pinned") props[pinProp.id] = true;
      const r = await noteFromTemplateAction(databaseId, template, props).catch(() => null);
      if (!r?.ok) return void showToast(r?.error ?? t("notities2.sjabloonFout"), { error: true });
      await api.reload(true);
      rememberUndo({ label: t("ongedaan2.notities.sjabloonWeg"), scope: `db:${databaseId}`, needsScope: true, run: async () => void (await api.removeRow(r.id)) });
      openNieuw();
      focusOnOpen.current = { id: r.id, target: "body" };
      select(r.id);
    } finally {
      creating.current = false;
    }
  };
  /** Alleen notities: een nieuwe notitie hoort in beeld. Stond je te zoeken of bij gedeelde notities, dan naar Recent. */
  const openNieuw = () => {
    if (!nieuw) return;
    if (query) setQuery("");
    if (list.startsWith("person:") || list === GEDEELD_MET_MIJ || list === DOOR_MIJ_GEDEELD) setList(RECENT);
  };

  // --- Lijsten en mappen beheren (opties en mappen van het keuzeveld) ---------------------------------------
  /** Geeft het id van de stap voor Ongedaan maken (voor de knop in de melding). */
  const saveListProp = (change: (p: Property) => Property, undoLabel = "Lijsten teruggezet"): string | null => {
    if (!listProp) return null;
    const apply = (s: DbSchema): DbSchema => ({ ...s, properties: s.properties.map((p) => (p.id === listProp.id ? change(p) : p)) });
    return api.batch(null, () => void api.saveSchema(apply(schema), { apply, undoLabel })).stepId;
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
    const stepId = saveListProp((p) => ({ ...p, options: (p.options ?? []).filter((x) => x.id !== o.id) }));
    if (list === `list:${o.id}`) setList(startLijst);
    showUndoToast(nieuw ? t("notities2.lijstWeg", { naam: o.name }) : `Lijst "${o.name}" verwijderd; wat erin stond, staat nu in Postvak In`, stepId);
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
    if (list === `folder:${id}`) setList(startLijst);
  };
  /** Een lijst naar een andere plek (slepen of Omhoog/Omlaag); met Ongedaan maken (Ctrl+Z of de melding). */
  const moveList = (id: string, to: ListMove) => saveListProp((p) => ({ ...p, options: moveListOption(p.options ?? [], id, to) }), "Volgorde van de lijsten teruggezet");
  const stepList = (o: Option, dir: -1 | 1) =>
    saveListProp((p) => ({ ...p, options: stepListOption(p.options ?? [], o.id, dir, (p.folders ?? []).map((f) => f.id)) }), "Volgorde van de lijsten teruggezet");
  const moveFolderTo = (id: string, to: { before: string } | { after: string }) =>
    saveListProp((p) => ({ ...p, folders: moveFolder(p.folders ?? [], id, to) }), "Volgorde van de mappen teruggezet");

  /**
   * Slepen om de volgorde te veranderen. Een lijst kan vóór of na een andere lijst (ook in of uit een map) en op de
   * kop van een map (onderaan in die map). Een map kan alleen vóór of na een andere map. Eigen dataTransfer-type, zodat
   * het niet botst met notities en taken naar een lijst slepen.
   */
  const reorderProps = (kind: "list" | "folder", id: string) => {
    if (!schemaEditable || !listProp) return {};
    const key = `${kind}:${id}`;
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.setData(LIST_DRAG, key);
        e.dataTransfer.effectAllowed = "move";
        setListDrag({ kind, id });
      },
      onDragEnd: () => (setListDrag(null), setListDrop(null)),
      onDragOver: (e: React.DragEvent) => {
        if (!listDrag || !e.dataTransfer.types.includes(LIST_DRAG)) return;
        if (listDrag.kind === "folder" && kind !== "folder") return;
        if (listDrag.kind === kind && listDrag.id === id) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        const r = e.currentTarget.getBoundingClientRect();
        const place = listDrag.kind === "list" && kind === "folder" ? "inside" : e.clientY - r.top < r.height / 2 ? "before" : "after";
        if (listDrop?.key !== key || listDrop.place !== place) setListDrop({ key, place });
      },
      onDragLeave: (e: React.DragEvent) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setListDrop((d) => (d?.key === key ? null : d));
      },
      onDrop: (e: React.DragEvent) => {
        if (!listDrag || !e.dataTransfer.types.includes(LIST_DRAG)) return;
        e.preventDefault();
        e.stopPropagation();
        const place = listDrop?.key === key ? listDrop.place : null;
        const dragged = listDrag;
        setListDrag(null);
        setListDrop(null);
        if (!place) return;
        if (dragged.kind === "folder") {
          if (kind === "folder" && place !== "inside") moveFolderTo(dragged.id, place === "before" ? { before: id } : { after: id });
        } else if (kind === "folder") moveList(dragged.id, { intoFolder: id });
        else moveList(dragged.id, place === "before" ? { before: id } : { after: id });
      },
    };
  };
  /** De klassen voor de sleep-aanwijzing: wordt gesleept, of komt ervoor, erna of erin. */
  const reorderClass = (kind: "list" | "folder", id: string) => {
    const key = `${kind}:${id}`;
    return (listDrag && `${listDrag.kind}:${listDrag.id}` === key ? " reordering" : "") + (listDrop?.key === key ? ` drop-${listDrop.place}` : "");
  };

  const setListView = (v: ListView) => {
    if (currentOption && schemaEditable) patchList(currentOption, { view: v });
    else setViews((x) => ({ ...x, [list]: v }));
  };

  // --- Toetsenbord ----------------------------------------------------------------------------------------
  const move = useCallback(
    (dir: 1 | -1) => {
      // Na Tab kan de focus op een andere titel staan dan de geopende notitie.
      const focused = document.activeElement?.closest<HTMLElement>("[data-note]");
      const from = focused && listRef.current?.contains(focused) ? focused.dataset.note : selectedId;
      const i = ordered.findIndex((r) => r.id === from);
      const next = ordered[i < 0 ? 0 : Math.min(ordered.length - 1, Math.max(0, i + dir))];
      if (!next) return;
      select(next.id, true);
      listRef.current?.querySelector<HTMLElement>(`[data-note="${next.id}"]`)?.focus();
    },
    [ordered, selectedId, select],
  );
  const backToList = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (selectedId) listRef.current?.querySelector<HTMLElement>(`[data-note="${selectedId}"]`)?.focus();
    if (!window.matchMedia("(min-width: 900px)").matches || listView !== "list") select(null);
  }, [selectedId, select, listView]);

  // Op het volle scherm overal: N nieuw, T snel toevoegen, / zoeken, j/k en ↑/↓ wisselen, Spatie (of E) afvinken.
  // Die lopen via het commandoregister (3.2, FU-3), zodat ? ze toont en ze gelijk zijn aan Mijn werk en de Inbox.
  // `isTyping` houdt de oude grens aan (ook keuzelijsten en open dialogen), bovenop die van de toetsenlaag.
  useToetsScope("lijst", full);
  useToetsScope("notities", full);
  const vrij = (e?: KeyboardEvent) => !e || !isTyping(e.target);
  useCommando("lijst.nieuw", (e) => vrij(e) && void create("", "title"), { enabled: full });
  useCommando("maak.vastleggen", (e) => vrij(e) && void addRef.current?.focus(), { enabled: full });
  useCommando("lijst.zoeken", (e) => vrij(e) && void searchRef.current?.focus(), { enabled: full });
  useCommando("lijst.volgende", (e) => vrij(e) && void move(1), { enabled: full });
  useCommando("lijst.vorige", (e) => vrij(e) && void move(-1), { enabled: full });
  const taakMetFocus = (doel: EventTarget | null) => {
    const el = doel as HTMLElement | null;
    const id = el?.getAttribute?.("data-note");
    const i = id ? itemById.get(id) : undefined;
    return i?.kind === "task" && listRef.current?.contains(el) ? i : undefined;
  };
  useCommando(
    "lijst.afhandelen",
    (e) => {
      // Alleen op een taakregel met de focus, zoals Spatie altijd deed; op een knop doet Spatie het gewone.
      const i = taakMetFocus(e?.target ?? document.activeElement);
      if (!i) return false;
      if (editableOf(i) && !e?.repeat) void toggleDone(i);
    },
    { enabled: full, kan: () => Boolean(taakMetFocus(document.activeElement)) },
  );

  // Esc terug naar de lijst en Enter de editor in blijven hier: die horen bij het volle scherm zelf.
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
      if (e.key === "Enter" && selectedId && document.activeElement?.getAttribute("data-note") === selectedId) {
        e.preventDefault();
        if (focusEditor.current) focusEditor.current();
        else focusOnOpen.current = { id: selectedId, target: "body", mayFocus: () => document.activeElement === e.target };
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  // Notities (Labs) opent met de cursor in de invoer, zodat je meteen kunt typen; wie T gewend is, houdt T. Niet op een telefoon (dan springt het
  // toetsenbord op), en niet als er al een notitie open is of je zelf al ergens in staat. Escape gaat er weer uit.
  useEffect(() => {
    if (!nieuw || !full || selectedId || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const nu = document.activeElement;
    if (nu && nu !== document.body && (isTyping(nu) || nu.closest("[role='dialog']"))) return;
    addRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen bij het openen van het scherm
  }, []);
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

  // --- Vegen op een telefoon (Labs, `mobiel-duim`; besluit 46) ---------------------------------------------------
  // Dezelfde taal als Mijn werk en de Inbox: een to-do is met rechts klaar en gaat met links naar morgen. Een notitie
  // heeft geen "klaar" of "later"; daar zet rechts hem vast, en links doet niets. Lang drukken is de rechtermuisknop.
  useVegen(listRef, {
    aan: useLab("mobiel-duim") && (listView === "list" || (nieuw && Boolean(query.trim()))),
    rij: "li",
    menu: "contextmenu",
    actie: (rij, richting) => {
      const i = itemById.get(rij.querySelector<HTMLElement>("[data-note]")?.dataset.note ?? "");
      if (!i || !editableOf(i)) return null;
      if (i.kind === "task") {
        if (richting === "rechts") return { label: t(i.done ? "vegen.open" : "vegen.klaar"), run: () => void toggleDone(i) };
        const morgen = addDays(today, 1);
        return !i.done && !remote(i) && (!i.due || (dueDay(i.due) ?? "") <= today)
          ? { label: t("vegen.morgen"), run: () => void setDue(i, morgen).then((stepId) => showUndoToast(t("vegen.naarMorgen", { titel: i.title || t("item.naamloos") }), stepId)) }
          : null;
      }
      if (richting === "links" || i.source !== "notes") return null;
      return { label: t(i.pinned ? "vegen.los" : "vegen.vast"), run: () => void togglePin(i).then((stepId) => showUndoToast(t(i.pinned ? "ongedaan2.notities.losgemaakt" : "ongedaan2.notities.vastgezet"), stepId)) };
    },
  });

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
    const notesOnly = { ok: false as const, why: t("notities.blijftInLijst") };
    if (key.startsWith("list:")) return i.source === "notes" ? { ok: true, run: () => moveToList(i, key.slice(5), true) } : notesOnly;
    if (key === "inbox") return i.source === "notes" ? { ok: true, run: () => moveToList(i, null, true) } : notesOnly;
    if (key.startsWith("label:")) {
      const l = labelOptions.find((o) => o.id === key.slice(6));
      if (i.source !== "notes" || !l) return { ok: false, why: t("labels.alleenNotities") };
      return { ok: true, run: () => void (!(i.labels ?? []).includes(l.id) && setLabels(i, [...(i.labels ?? []), l.id]).then((stepId) => showUndoToast(`#${l.name} erbij`, stepId))) };
    }
    if (key === "pinned")
      return i.source === "notes"
        ? { ok: true, run: () => void (!i.pinned && togglePin(i).then((stepId) => showUndoToast(t("ongedaan2.notities.vastgezet"), stepId))) }
        : { ok: false, why: "Vastzetten kan alleen in je Notities." };
    if (key === "today" || key === "week") {
      if (i.kind !== "task") return { ok: false, why: t("notities.geenDeadline") };
      const day = key === "today" ? today : addDays(today, 1);
      return { ok: true, run: () => void setDue(i, day).then(() => showToast(`Deadline: ${dayLabel(day, today).toLowerCase()}`)) };
    }
    if (key === "done") return i.kind === "task" ? { ok: true, run: () => void (!i.done && toggleDone(i)) } : { ok: false, why: t("notities.alleenTodo") };
    return { ok: false, why: t("notities2.kanNiet") };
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
    if (gedeeldeLijst) return gedeeldeLijst.name || t("item.naamloos");
    if (nieuw) {
      if (currentOption) return currentOption.name || t("item.naamloos");
      if (currentLabel) return `#${currentLabel.name}`;
      if (list.startsWith("folder:")) return folders.find((f) => f.id === list.slice(7))?.name ?? t("notities2.recent");
      if (list.startsWith("person:")) return [...(shared?.items ?? []), ...lijsten, ...(paginas ?? [])].find((i) => i.owner?.id === list.slice(7))?.owner?.name ?? t("teller.gedeeldMetMij");
      return t(list === "pinned" ? "notities2.vastgezet" : list === ZONDER_LIJST ? "notities2.zonderLijst" : list === GEDEELD_MET_MIJ ? "teller.gedeeldMetMij" : list === DOOR_MIJ_GEDEELD ? "teller.doorMijGedeeld" : "notities2.recent");
    }
    const smart = SMART_LISTS.find((s) => s.key === list);
    if (smart) return smart.label;
    if (isStatusList) return srcByList(list)?.title || (list === TODO_LIST ? t("notities.todoLijst") : "Kalender en taken");
    if (currentOption) return currentOption.name || "Naamloos";
    if (currentLabel) return `#${currentLabel.name}`;
    if (list.startsWith("folder:")) return folders.find((f) => f.id === list.slice(7))?.name ?? "Map";
    return "Alles";
  })();
  // "+" op de telefoon legt vast in de lijst die open staat.
  const verversGedeeld = shared?.reload;
  const verversOpen = useCallback(() => void verversGedeeld?.(), [verversGedeeld]);
  useOpenPlek("lijst", !full ? null
    : gedeeldeLijst ? (gedeeldeLijst.level === "edit" ? { naam: listTitle, gedeeld: gedeeldeLijst.key } : null)
    : !editable ? null
    : currentOption ? { naam: listTitle, lijst: currentOption.id, taken: listKind(currentOption) === "task" }
    : isTaskContext ? { naam: listTitle, taken: true }
    : currentLabel ? { naam: listTitle, label: currentLabel.name }
    : list === "pinned" ? { naam: listTitle, vastgezet: true }
    : null, verversOpen);
  const zoekt = nieuw && Boolean(query.trim());
  const showListChip = !singleList || zoekt;

  // Geef de rijen een vaste verwijzing naar de acties. Werk die bij zodra React de nieuwe
  // gegevens heeft getoond, zodat een klik altijd de laatste rechten, selectie en filters gebruikt.
  const handlers: EntryActions = {
    select, openMenu, prefetch, cancelPrefetch, toggleDone,
    openWidget: (href) => router.push(href),
    drag: (id) => {
      setDragId(id);
      if (!id) setDropOver(null);
    },
  };
  const entryActions = useRef(handlers);
  useLayoutEffect(() => { entryActions.current = handlers; });
  const entry = useCallback((i: NoteItem, card: boolean, active: boolean, compact = false, batch?: number) => (
    <NoteEntry
      key={i.id}
      item={i}
      actions={entryActions}
      card={card}
      compact={compact}
      batch={batch}
      href={mode === "widget" ? fullHref(i.id) : undefined}
      full={full}
      editable={editableOf(i)}
      active={active}
      justDone={justDone.has(i.id)}
      dragging={dragId === i.id}
      menuOpen={menu?.id === i.id}
      text={i.kind === "note" || card ? textOf(i) : ""}
      today={today}
      timestamp={sort === "created" ? i.createdAt : (liveTime[i.id] ?? i.updatedAt)}
      opt={showListChip ? optionOf(i) : undefined}
      sourceTitle={showListChip && i.source === "todo" ? srcOf(i)?.title || t("notities.todoLijst") : undefined}
      kids={subtasks.get(i.id)}
      parent={i.parentId ? itemById.get(i.parentId) : undefined}
      labelOptions={labelOptions}
      currentLabel={currentLabel?.id}
      itemTitle={itemLinks?.links[i.id]?.title}
      fotos={nieuw}
      zoek={zoekt ? query.trim() : undefined}
      zin={zoekt ? zoek.hits[i.id] : undefined}
    />
  ), [nieuw, zoekt, query, zoek.hits, mode, fullHref, full, editableOf, justDone, dragId, menu?.id, textOf, today, sort, liveTime, showListChip, optionOf, srcOf, subtasks, itemById, labelOptions, currentLabel?.id, itemLinks?.links]);
  const itemBody = (i: NoteItem) => entry(i, true, i.id === selectedId);
  const noteItem = useCallback((i: NoteItem, active = false, compact = false, batch?: number) => entry(i, false, active, compact, batch), [entry]);

  // --- Zijbalk ----------------------------------------------------------------------------------------------
  const sideItem = (key: string, label: string, icon: React.ReactNode, count: number | undefined, menu?: React.ReactNode, deel?: string) => (
    <li key={key} className={"tt-list-row" + (key.startsWith("list:") ? reorderClass("list", key.slice(5)) : "")} {...(key.startsWith("list:") ? reorderProps("list", key.slice(5)) : {})}>
      <button
        type="button"
        className={"tt-list" + (list === key ? " active" : "") + (dropOver === key ? " drop-ok" : "")}
        onClick={() => setList(key)}
        aria-current={list === key ? "true" : undefined}
        {...(editable ? dropProps(key) : {})}
      >
        {icon}
        <span className="tt-list-name">{label}</span>
        {deel && <span className="deel-teken" role="img" aria-label={t("lijstDelen.teken", { namen: deel })} title={t("lijstDelen.teken", { namen: deel })}><Share2 aria-hidden /></span>}
        <span className="tt-count">{count || ""}</span>
      </button>
      {menu}
    </li>
  );
  const listMenu = (o: Option) =>
    schemaEditable ? (
      <Popover label={`Lijst ${o.name} aanpassen`} trigger={<MoreHorizontal aria-hidden />} triggerClassName="tt-list-menu" width={kanDelen(o) ? 380 : 250}>
        {(close) => <LijstMenu delen={kanDelen(o) ? naDelen : null} gedeeldMet={deelNamen(o.id)} zonderSoort={nieuw} option={o} folders={folders} onChange={(patch) => patchList(o, patch)} onNewFolder={addFolder} onDelete={() => (deleteList(o), close())} onMove={(dir) => stepList(o, dir)} />}
      </Popover>
    ) : undefined;
  /** Een lijst van een collega als rij in de zijbalk; een eigen lijst krijgt het teken als hij gedeeld is. */
  const gedeeldeRij = (l: (typeof lijsten)[number]) => sideItem(l.key, l.name || t("item.naamloos"), <span className={`tt-dot c-${l.color}`} aria-hidden />, l.aantal);
  const eigenRij = (o: Option) => sideItem(`list:${o.id}`, o.name || t("item.naamloos"), listIcon(o), counts[`list:${o.id}`], listMenu(o), deelNamen(o.id));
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
    if (listView !== "board") return [];
    if (nieuw) return notitieKolommen(visibleItems, list, options, labelOptions);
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
    if (nieuw) {
      // Kolommen per label (binnen één lijst): het eerste label is de kolom. Anders per lijst, zoals slepen naar links.
      if (col === "geen-label" || (col.startsWith("label:") && (currentOption || list === ZONDER_LIJST))) {
        if (i.source !== "notes") return void showToast(t("labels.alleenNotities"));
        const rest = (i.labels ?? []).slice(1);
        const naar = col === "geen-label" ? [] : [col.slice(6), ...rest.filter((l) => l !== col.slice(6))];
        if (naar.join() !== (i.labels ?? []).join()) void setLabels(i, naar);
        return;
      }
      const a = dropAction(col, i);
      return a.ok ? a.run() : void showToast(a.why);
    }
    if (byDue) {
      if (col === "done") return void (!i.done && toggleDone(i));
      if (col === "overdue") return;
      if (i.done) void toggleDone(i);
      const day = col === "today" ? today : col === "week" ? addDays(today, 1) : col === "later" ? addDays(today, 7) : null;
      void setDue(i, day);
      return;
    }
    if (i.source !== "notes" || col === TODO_LIST || col === CALENDAR_LIST || col === ASSIGNED_LIST) return void showToast(t("notities.blijftInLijst"));
    moveToList(i, col === "inbox" ? null : col);
  };

  const calendarItems = listView !== "calendar" ? [] : list === "today" || list === "week" ? filterItems(items, "all", today) : singleList ? filterItems(items, list, today) : visibleItems;
  const wide = listView !== "list" && !zoekt;
  const selectedTitle = (selected?.source === "todo" ? srcOf(selected)?.rows : selected?.source === "notes" ? rows : undefined)?.find((r) => r.id === selected?.id)?.title ?? selected?.title ?? "";
  /**
   * Of een deadline hier zinvol is: bij taken, en in Postvak In (een deadline maakt er een taak van). Een notitie in een
   * notitielijst krijgt er geen; heeft hij er al een (van vroeger), dan kun je die nog zien en weghalen.
   */
  const datesFor = (i: NoteItem) => nieuw ? i.kind === "task" : i.kind === "task" || !(i.source === "notes" && optionOf(i));
  const dueClass = (i: NoteItem) => (!i.due ? " empty" : i.done ? "" : isTeLaat(i.due, today) ? " overdue" : dueDay(i.due) === today ? " today" : "");

  return { paginas: paginas ?? [], recent, lijsten, gedeeldeLijst, gedeeldeRij, eigenRij, deelNamen, naDelen, magWeg, nieuw, opScherm, zoek, zoekFilter, setZoekFilter, createFromTemplate, subtasks, canHaveSubtasks, addSubtask, detachSubtask, labelOptions, labelProp, currentLabel, toggleLabel, addNewLabel, labelMenu, labelIcon, mode, api, databaseId, databaseTitle, schema, view, rows, editable, schemaEditable, previews, initialSelected, initialList, sources, assigned, shared, itemLinks, canLinkItem, srcOf, srcByList, full, router, today, listProp, pinProp, options, folders, fullHref, list, setList, sorts, setSorts, legacySort, setLegacySort, views, setViews, closed, setClosed, selectedId, setSelectedId, sideOpen, setSideOpen, query, setQuery, newList, setNewList, newListRef, menu, setMenu, justDone, setJustDone, dropOver, setDropOver, dragId, setDragId, sound, setSound, note, setNote, noteError, setNoteError, liveText, setLiveText, liveTime, setLiveTime, listRef, rootRef, layout, searchRef, addRef, focusEditor, focusOnOpen, toggleClosed, select, items, itemById, apiOf, editableOf, textOf, optionOf, folderLists, currentOption, isStatusList, isTaskContext, singleList, listView, contextKind, behaviour, sort, setSort, counts, frozen, visibleItems, groups, ordered, selected, cache, inflight, who, load, prefetch, changeTimer, onDocChange, updatePreview, ensureFields, priorityField, REPEAT_FIELD, reminders, loadReminders, setRepeat, setDue, linger, celebrate, toggleDone, togglePin, setPriority, setReminder, moveToList, remove, creating, create, saveListProp, patchList, addList, deleteList, addFolder, renameFolder, deleteFolder, setListView, move, backToList, onListKey, focusNow, startFocusOn, openMenu, closeMenu, menuItem, dropAction, dropProps, listTitle, showListChip, itemBody, noteItem, sideItem, listMenu, listIcon, looseLists, reorderProps, reorderClass, moveList, moveFolderTo, viewSwitch, byDue, boardColumns, onBoardDrop, calendarItems, wide, selectedTitle, datesFor, dueClass };
}

export type NotesUi = ReturnType<typeof useNotesController>;
