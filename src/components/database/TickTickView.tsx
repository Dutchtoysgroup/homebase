"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import {
  ArrowDownUp,
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  Inbox,
  Maximize2,
  MoreHorizontal,
  NotebookText,
  PanelLeft,
  Pin,
  Plus,
  Search,
  SquarePen,
  Trash2,
} from "lucide-react";
import { COLORS, COLOR_LABELS, newId, noteListProperty, notePinProperty, PIN_PROPERTY_NAME, type Color, type DbSchema, type Option, type Props, type Row, type View } from "@/lib/db-model";
import { extractText } from "@/lib/yjs-text";
import { openNote } from "@/app/actions";
import { EditorLoader } from "@/components/editor/EditorLoader";
import { EditorSkeleton } from "@/components/Skeletons";
import { showToast } from "@/components/Toast";
import { Popover } from "./Popover";
import type { DatabaseApi } from "./useDatabase";

/**
 * Notities in de stijl van TickTick: snel en simpel. Drie vormen van één onderdeel:
 * - "full": het scherm Notities (/notities), over de hele hoogte, met sneltoetsen en de notitie in de URL;
 * - "page": de weergave TickTick op de pagina van de database;
 * - "widget": als blok op een andere pagina (bijvoorbeeld je werkplek): vastgezet en recent, snel toevoegen.
 *
 * Snel omdat lijsten, zoeken en sorteren in de browser gebeuren, geopende notities bewaard blijven (en de buren alvast
 * worden opgehaald), en een nieuwe notitie meteen opengaat. Wat je typt, staat direct in de lijst.
 */

export type NotesMode = "full" | "page" | "widget";
type ListKey = "all" | "pinned" | "none" | string;
type Sort = "updated" | "created" | "title";
type CachedNote = { state: string | null; editable: boolean };

const SORT_LABELS: Record<Sort, string> = { updated: "Laatst bewerkt", created: "Laatst gemaakt", title: "Naam (A–Z)" };
const SORT_ORDER: Sort[] = ["updated", "created", "title"];
const KEY = (databaseId: string) => `homebase:notities:${databaseId}`;
const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const PREVIEW = 160;
const WIDGET_ROWS = 6;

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

function readStored(databaseId: string): { list?: ListKey; sort?: Sort; selected?: string; side?: boolean } {
  try {
    return JSON.parse(localStorage.getItem(KEY(databaseId)) ?? "{}");
  } catch {
    return {};
  }
}

const isTyping = (el: EventTarget | null) => Boolean((el as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable=''], dialog[open]"));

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
  /** Alleen "full": de notitie uit de URL. */
  initialSelected?: string | null;
}

export function TickTickView({ mode, api, databaseId, databaseTitle, schema, view, rows, editable, schemaEditable, previews, initialSelected }: NotesProps) {
  const full = mode === "full";
  const router = useRouter();
  const listProp = noteListProperty(schema, view);
  const pinProp = notePinProperty(schema);
  const options: Option[] = useMemo(() => listProp?.options ?? [], [listProp]);
  const fullHref = (noteId?: string) => `/notities?db=${databaseId}${noteId ? `&notitie=${noteId}` : ""}`;

  const [list, setList] = useState<ListKey>("all");
  const [sort, setSort] = useState<Sort>("updated");
  const [selectedId, setSelectedId] = useState<string | null>(initialSelected ?? null);
  const [sideOpen, setSideOpen] = useState(true);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [draft, setDraft] = useState("");
  const [newList, setNewList] = useState<string | null>(null);
  const [note, setNote] = useState<(CachedNote & { id: string }) | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  // Live: wat je net typte (tekst en tijd), vóór de server het weet.
  const [liveText, setLiveText] = useState<Record<string, string>>({});
  const [liveTime, setLiveTime] = useState<Record<string, string>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusEditor = useRef<(() => void) | null>(null);
  const focusOnOpen = useRef<"title" | "body" | null>(null);

  // --- Onthouden: lijst, sortering, zijbalk en (buiten het volle scherm) de laatste notitie ----------------------
  useEffect(() => {
    const s = readStored(databaseId);
    if (s.list) setList(s.list);
    if (s.sort && SORT_ORDER.includes(s.sort)) setSort(s.sort);
    if (s.side === false) setSideOpen(false);
    if (mode === "page" && s.selected && window.matchMedia("(min-width: 900px)").matches) setSelectedId(s.selected);
  }, [databaseId, mode]);
  useEffect(() => {
    try {
      localStorage.setItem(KEY(databaseId), JSON.stringify({ list, sort, side: sideOpen, selected: selectedId ?? undefined }));
    } catch {
      /* geen opslag beschikbaar */
    }
  }, [databaseId, list, sort, sideOpen, selectedId]);

  // --- De notitie in de URL (volle scherm): delen, bladwijzers, en de terugknop van de telefoon ----------------
  const select = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (!full) return;
      const url = new URL(window.location.href);
      const had = url.searchParams.get("notitie");
      if (id) url.searchParams.set("notitie", id);
      else url.searchParams.delete("notitie");
      // Van de lijst naar een notitie is een stap terug waard (telefoon); tussen notities wisselen niet.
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

  // --- Afgeleide gegevens -----------------------------------------------------------------------------------
  const isPinned = useCallback((r: Row) => Boolean(pinProp && r.props[pinProp.id] === true), [pinProp]);
  const listOf = useCallback((r: Row) => (listProp ? ((r.props[listProp.id] as string | null | undefined) ?? null) : null), [listProp]);
  const known = useCallback((l: string | null) => Boolean(l && options.some((o) => o.id === l)), [options]);
  const textOf = useCallback((r: Row) => liveText[r.id] ?? previews?.[r.id] ?? "", [liveText, previews]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length, pinned: 0, none: 0 };
    for (const r of rows) {
      if (isPinned(r)) c.pinned++;
      const l = listOf(r);
      if (known(l)) c[l!] = (c[l!] ?? 0) + 1;
      else c.none++;
    }
    return c;
  }, [rows, isPinned, listOf, known]);

  // De open notitie houdt zijn plek in de lijst zolang hij open is (anders springt hij weg terwijl je typt).
  const frozen = useRef<{ id: string; at: string } | null>(null);
  useEffect(() => {
    const r = rows.find((x) => x.id === selectedId);
    frozen.current = r ? { id: r.id, at: frozen.current?.id === r.id ? frozen.current.at : r.updatedAt } : null;
  }, [selectedId, rows]);

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const inList = rows.filter((r) => {
      if (list === "pinned") return isPinned(r);
      if (list === "none") return !known(listOf(r));
      if (list !== "all") return listOf(r) === list;
      return true;
    });
    const found = q ? inList.filter((r) => r.title.toLowerCase().includes(q) || textOf(r).toLowerCase().includes(q)) : inList;
    const at = (r: Row) => (frozen.current?.id === r.id ? frozen.current.at : r.updatedAt);
    const sorted = [...found].sort((a, b) =>
      sort === "title"
        ? (a.title || "").localeCompare(b.title || "", "nl", { sensitivity: "base" })
        : sort === "created"
          ? b.createdAt.localeCompare(a.createdAt)
          : at(b).localeCompare(at(a)),
    );
    return { pinned: list === "pinned" ? sorted : sorted.filter(isPinned), rest: list === "pinned" ? [] : sorted.filter((r) => !isPinned(r)) };
  }, [rows, list, deferredQuery, sort, isPinned, listOf, known, textOf]);
  const ordered = useMemo(() => [...(pinnedOpen || list === "pinned" ? visible.pinned : []), ...visible.rest], [visible, pinnedOpen, list]);
  const selected = rows.find((r) => r.id === selectedId) ?? null;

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
        const c = { state: n.state, editable: n.editable };
        // Een versie die de editor intussen al bijwerkte, gaat voor.
        if (!cache.current.has(id)) cache.current.set(id, c);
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
        () => !cancelled && setNoteError("Deze notitie kon niet geopend worden. Misschien is hij verwijderd."),
      );
    // De buren alvast, zodat pijltje omlaag of omhoog direct is.
    const i = ordered.findIndex((r) => r.id === selectedId);
    for (const r of [ordered[i + 1], ordered[i - 1]]) if (r) prefetch(r.id);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, mode, load, prefetch]);

  // "Titel krijgt focus" geldt alleen voor de notitie die net gemaakt is.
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

  // --- Acties -----------------------------------------------------------------------------------------------
  const currentListValue = list !== "all" && list !== "pinned" && list !== "none" ? list : null;
  const creating = useRef(false);
  const create = async (title: string, focus: "title" | "body") => {
    if (!editable || creating.current) return;
    creating.current = true;
    try {
      const props: Props = {};
      if (listProp && currentListValue) props[listProp.id] = currentListValue;
      if (pinProp && list === "pinned") props[pinProp.id] = true;
      const row = await api.addRow({ title, props });
      if (!row) return;
      // Een nieuwe notitie is leeg: niets op te halen.
      cache.current.set(row.id, { state: null, editable: true });
      focusOnOpen.current = focus;
      if (mode === "widget") router.push(fullHref(row.id));
      else select(row.id);
    } finally {
      creating.current = false;
    }
  };

  /** Vastzetten = het vinkje "Vastgezet"; de eerste keer wordt het veld gemaakt (alleen wie velden mag aanpassen). */
  const togglePin = async (row: Row) => {
    let prop = pinProp;
    if (!prop) {
      if (!schemaEditable) return;
      const created = { id: newId("p"), name: PIN_PROPERTY_NAME, type: "checkbox" as const };
      const add = (s: DbSchema): DbSchema => (notePinProperty(s) ? s : { ...s, properties: [...s.properties, created] });
      const r = await api.saveSchema(add(schema), { apply: add, noUndo: true });
      if (!r?.ok) return;
      prop = notePinProperty(r.schema);
      if (!prop) return;
    }
    await api.updateRow(row.id, { props: { [prop.id]: !(row.props[prop.id] === true) } });
  };

  const moveToList = (row: Row, optionId: string | null) => {
    if (listProp) void api.updateRow(row.id, { props: { [listProp.id]: optionId } });
  };

  const remove = (row: Row) => {
    const i = ordered.findIndex((r) => r.id === row.id);
    const next = ordered[i + 1] ?? ordered[i - 1] ?? null;
    void api.removeRow(row.id);
    select(next && next.id !== row.id && window.matchMedia("(min-width: 900px)").matches ? next.id : null);
    showToast(`"${row.title || "Naamloos"}" staat in de prullenbak`, {
      action: { label: "Ongedaan maken", run: () => void api.undo().then((label) => label && showToast(label)) },
    });
  };

  // Lijsten beheren: dat zijn de opties van het keuzeveld.
  const saveOptions = (change: (opts: Option[]) => Option[]) => {
    if (!listProp) return;
    const apply = (s: DbSchema): DbSchema => ({
      ...s,
      properties: s.properties.map((p) => (p.id === listProp.id ? { ...p, options: change(p.options ?? []) } : p)),
    });
    void api.saveSchema(apply(schema), { apply, undoLabel: "Lijst teruggezet" });
  };
  const addList = (name: string) => {
    const clean = name.trim();
    if (!clean || !listProp) return;
    const existing = options.find((o) => o.name.toLowerCase() === clean.toLowerCase());
    const option = existing ?? api.createOption(listProp.id, clean);
    if (option) setList(option.id);
  };
  const renameList = (o: Option, name: string) => {
    const clean = name.trim().slice(0, 100);
    if (clean && clean !== o.name) saveOptions((opts) => opts.map((x) => (x.id === o.id ? { ...x, name: clean } : x)));
  };
  const recolorList = (o: Option, color: Color) => saveOptions((opts) => opts.map((x) => (x.id === o.id ? { ...x, color } : x)));
  const deleteList = (o: Option) => {
    saveOptions((opts) => opts.filter((x) => x.id !== o.id));
    if (list === o.id) setList("all");
    showToast(`Lijst "${o.name}" verwijderd; de notities staan nu bij Zonder lijst`, {
      action: { label: "Ongedaan maken", run: () => void api.undo().then((label) => label && showToast(label)) },
    });
  };

  // --- Toetsenbord ----------------------------------------------------------------------------------------
  const move = useCallback(
    (dir: 1 | -1) => {
      const i = ordered.findIndex((r) => r.id === selectedId);
      const next = ordered[i < 0 ? 0 : Math.min(ordered.length - 1, Math.max(0, i + dir))];
      if (!next) return;
      select(next.id);
      listRef.current?.querySelector<HTMLElement>(`[data-note="${next.id}"]`)?.focus({ preventScroll: false });
    },
    [ordered, selectedId, select],
  );
  const backToList = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (selectedId) listRef.current?.querySelector<HTMLElement>(`[data-note="${selectedId}"]`)?.focus();
    if (!window.matchMedia("(min-width: 900px)").matches) select(null);
  }, [selectedId, select]);

  // Op het volle scherm overal: N nieuwe notitie, / zoeken, ↑/↓ wisselen, Esc terug naar de lijst.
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
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  // Op de databasepagina alleen binnen de lijst (daar houdt de database toetsen bij zich).
  const onListKey = (e: React.KeyboardEvent) => {
    if (full || isTyping(e.target)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    }
  };

  // --- Weergave -------------------------------------------------------------------------------------------
  const listTitle =
    list === "all" ? "Alle notities" : list === "pinned" ? "Vastgezet" : list === "none" ? "Zonder lijst" : (options.find((o) => o.id === list)?.name ?? "Alle notities");
  const optionOf = (r: Row) => options.find((o) => o.id === listOf(r));

  const noteItem = (r: Row, opts: { compact?: boolean } = {}) => {
    const opt = optionOf(r);
    const text = textOf(r);
    const inner = (
      <>
        <span className="tt-note-title">
          <span>{r.title || "Naamloos"}</span>
          {isPinned(r) && <Pin aria-label="Vastgezet" className="tt-pin-mark" />}
        </span>
        {text && !opts.compact && <span className="tt-note-preview">{text}</span>}
        <span className="tt-note-meta">
          {noteDate(sort === "created" ? r.createdAt : (liveTime[r.id] ?? r.updatedAt))}
          {opt && (list === "all" || list === "pinned" || mode === "widget") && (
            <>
              <span className={`tt-dot c-${opt.color}`} aria-hidden />
              <span>{opt.name}</span>
            </>
          )}
        </span>
      </>
    );
    if (mode === "widget")
      return (
        <li key={r.id}>
          {/* In de editor komt een klik op een gewone link niet aan; daarom zelf navigeren. */}
          <a href={fullHref(r.id)} className="tt-note" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => (e.preventDefault(), router.push(fullHref(r.id)))}>
            {inner}
          </a>
        </li>
      );
    return (
      <li key={r.id}>
        <button
          type="button"
          data-note={r.id}
          className={"tt-note" + (r.id === selectedId ? " active" : "")}
          onClick={() => select(r.id)}
          onPointerEnter={() => prefetch(r.id)}
          onFocus={() => prefetch(r.id)}
          aria-current={r.id === selectedId ? "true" : undefined}
        >
          {inner}
        </button>
      </li>
    );
  };

  // Blok op een andere pagina: kort en krachtig.
  if (mode === "widget") {
    const recent = [...visible.pinned, ...visible.rest].slice(0, WIDGET_ROWS);
    return (
      <div className="tt-widget">
        <div className="tt-widget-head">
          <a href={fullHref()} className="tt-widget-title" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => (e.preventDefault(), router.push(fullHref()))}>
            <NotebookText aria-hidden /> {databaseTitle || "Notities"}
          </a>
          <span className="tt-count">{rows.length}</span>
          <a href={fullHref()} className="btn ghost small tt-widget-all" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => (e.preventDefault(), router.push(fullHref()))}>
            Alle notities <Maximize2 aria-hidden />
          </a>
        </div>
        {editable && <QuickAdd value={draft} onChange={setDraft} onSubmit={(t) => void create(t, "body")} placeholder="Notitie toevoegen" />}
        <ul className="tt-widget-list">{recent.map((r) => noteItem(r))}</ul>
        {!rows.length && <p className="muted tt-empty">Nog geen notities.</p>}
      </div>
    );
  }

  const sideItem = (key: ListKey, label: string, icon: React.ReactNode, count: number | undefined, option?: Option) => (
    <li key={key} className="tt-list-row">
      <button type="button" className={"tt-list" + (list === key ? " active" : "")} onClick={() => setList(key)} aria-current={list === key ? "true" : undefined}>
        {icon}
        <span className="tt-list-name">{label}</span>
        <span className="tt-count">{count || ""}</span>
      </button>
      {option && schemaEditable && (
        <Popover label={`Lijst ${option.name} aanpassen`} trigger={<MoreHorizontal aria-hidden />} triggerClassName="tt-list-menu" width={230}>
          {(close) => <ListMenu option={option} onRename={(n) => renameList(option, n)} onColor={(c) => recolorList(option, c)} onDelete={() => (deleteList(option), close())} />}
        </Popover>
      )}
    </li>
  );

  return (
    <div className={`tt tt-${mode}` + (selected ? " tt-has-note" : "") + (sideOpen ? "" : " tt-side-closed")}>
      <nav className="tt-side" aria-label="Lijsten">
        <ul>
          {sideItem("all", "Alle notities", <Inbox aria-hidden className="tt-list-icon" />, counts.all)}
          {sideItem("pinned", "Vastgezet", <Pin aria-hidden className="tt-list-icon" />, counts.pinned)}
        </ul>
        <p className="tt-side-head">Lijsten</p>
        <ul>
          {options.map((o) => sideItem(o.id, o.name || "Naamloos", <span className={`tt-dot c-${o.color}`} aria-hidden />, counts[o.id], o))}
          {counts.none > 0 && sideItem("none", "Zonder lijst", <span className="tt-dot tt-dot-empty" aria-hidden />, counts.none)}
        </ul>
        {!listProp && <p className="muted tt-hint">Voeg een veld van het type Keuze toe; de opties worden je lijsten.</p>}
        {listProp && schemaEditable && editable &&
          (newList === null ? (
            <button type="button" className="btn ghost small tt-add-list" onClick={() => setNewList("")}>
              <Plus aria-hidden /> Lijst
            </button>
          ) : (
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
              className="tt-input"
              autoFocus
              value={newList}
              placeholder="Naam van de lijst…"
              aria-label="Naam van de nieuwe lijst"
              onChange={(e) => setNewList(e.target.value)}
              onBlur={() => setNewList(null)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  addList(newList);
                  setNewList(null);
                } else if (e.key === "Escape") setNewList(null);
              }}
            />
          ))}
      </nav>

      <section className="tt-middle" aria-label={listTitle} onKeyDown={onListKey}>
        <div className="tt-middle-head">
          <button type="button" className="btn ghost small tt-side-toggle" onClick={() => setSideOpen((o) => !o)} aria-pressed={sideOpen} title={sideOpen ? "Lijsten verbergen" : "Lijsten tonen"} aria-label={sideOpen ? "Lijsten verbergen" : "Lijsten tonen"}>
            <PanelLeft aria-hidden />
          </button>
          <h2>{listTitle}</h2>
          <button
            type="button"
            className="btn ghost small"
            title={`Sorteren: ${SORT_LABELS[sort]}`}
            aria-label={`Sorteren: ${SORT_LABELS[sort]}. Klik voor de volgende sortering.`}
            onClick={() => setSort(SORT_ORDER[(SORT_ORDER.indexOf(sort) + 1) % SORT_ORDER.length])}
          >
            <ArrowDownUp aria-hidden />
          </button>
          {editable && (
            <button type="button" className="btn ghost small" onClick={() => void create("", "title")} title={full ? "Nieuwe notitie (N)" : "Nieuwe notitie"} aria-label="Nieuwe notitie">
              <SquarePen aria-hidden />
            </button>
          )}
          {mode === "page" && (
            <Link href={fullHref(selectedId ?? undefined)} className="btn ghost small" title="Openen op het scherm Notities" aria-label="Openen op het scherm Notities">
              <Maximize2 aria-hidden />
            </Link>
          )}
        </div>
        {editable && <QuickAdd value={draft} onChange={setDraft} onSubmit={(t) => void create(t, "body")} placeholder={currentListValue ? `Notitie toevoegen aan "${listTitle}"` : "Notitie toevoegen"} />}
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
        <div className="tt-notes" ref={listRef}>
          {visible.pinned.length > 0 && list !== "pinned" && (
            <>
              <button type="button" className="tt-group" onClick={() => setPinnedOpen((o) => !o)} aria-expanded={pinnedOpen}>
                <ChevronDown aria-hidden className={"tt-chevron" + (pinnedOpen ? "" : " closed")} />
                Vastgezet <span className="tt-count">{visible.pinned.length}</span>
              </button>
              {pinnedOpen && <ul>{visible.pinned.map((r) => noteItem(r))}</ul>}
            </>
          )}
          {list === "pinned" ? (
            <ul>{visible.pinned.map((r) => noteItem(r))}</ul>
          ) : (
            visible.rest.length > 0 && (
              <>
                {visible.pinned.length > 0 && <p className="tt-group tt-group-static">Notities <span className="tt-count">{visible.rest.length}</span></p>}
                <ul>{visible.rest.map((r) => noteItem(r))}</ul>
              </>
            )
          )}
          {!visible.pinned.length && !visible.rest.length && (
            <p className="muted tt-empty">{query ? "Geen notities gevonden." : list === "pinned" ? "Nog niets vastgezet." : editable ? "Nog geen notities. Typ hierboven, of druk op N." : "Nog geen notities."}</p>
          )}
        </div>
      </section>

      <section className="tt-detail" aria-label="Notitie">
        {!selected ? (
          <div className="tt-empty-detail">
            <NotebookText aria-hidden />
            <p className="muted">{editable ? (full ? "Kies een notitie, of druk op N voor een nieuwe." : "Kies een notitie, of maak een nieuwe.") : "Kies een notitie."}</p>
          </div>
        ) : (
          <>
            <div className="tt-detail-bar">
              <button type="button" className="btn ghost small tt-back" onClick={() => select(null)} aria-label="Terug naar de lijst">
                <ChevronLeft aria-hidden /> Notities
              </button>
              {listProp && (
                <span className={"tt-chip-select" + (optionOf(selected) ? ` c-${optionOf(selected)!.color}` : "")}>
                  <select aria-label="Lijst" value={known(listOf(selected)) ? listOf(selected)! : ""} disabled={!editable} onChange={(e) => moveToList(selected, e.target.value || null)}>
                    <option value="">Zonder lijst</option>
                    {options.map((o) => (
                      <option key={o.id} value={o.id}>{o.name || "Naamloos"}</option>
                    ))}
                  </select>
                </span>
              )}
              <span className="tt-detail-spacer" />
              {editable && (pinProp || schemaEditable) && (
                <button
                  type="button"
                  className={"btn ghost small tt-icon-btn" + (isPinned(selected) ? " on" : "")}
                  onClick={() => void togglePin(selected)}
                  aria-pressed={isPinned(selected)}
                  title={isPinned(selected) ? "Losmaken" : "Vastzetten"}
                  aria-label={isPinned(selected) ? "Losmaken" : "Vastzetten"}
                >
                  <Pin aria-hidden />
                </button>
              )}
              <Popover label="Meer" trigger={<MoreHorizontal aria-hidden />} triggerClassName="btn ghost small tt-icon-btn" width={220}>
                {(close) => (
                  <ul className="opt-list">
                    <li>
                      <Link href={`/p/${selected.id}`} onClick={close}>
                        <ExternalLink className="inline-icon" aria-hidden /> Openen als pagina
                      </Link>
                    </li>
                    {editable && (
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
            </div>
            <div className="tt-sheet">
              <NoteTitle
                key={`t-${selected.id}`}
                row={selected}
                editable={editable}
                autoFocus={focusOnOpen.current === "title"}
                onSave={(title) => api.updateRow(selected.id, { title })}
                onEnter={() => {
                  // Is de editor nog niet klaar, dan zet hij de cursor erin zodra hij er is.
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
                    editable={note.editable && editable}
                    userName={who.current.userName}
                    userId={who.current.userId}
                    template={null}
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
    </div>
  );
}

function QuickAdd({ value, onChange, onSubmit, placeholder }: { value: string; onChange: (v: string) => void; onSubmit: (title: string) => void; placeholder: string }) {
  return (
    <form
      className="tt-add"
      onSubmit={(e) => {
        e.preventDefault();
        const t = value.trim();
        if (!t) return;
        onChange("");
        onSubmit(t);
      }}
    >
      <Plus aria-hidden className="tt-add-icon" />
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
        className="tt-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={`${placeholder} (Enter)`}
      />
    </form>
  );
}

/** Lijst aanpassen: naam, kleur, verwijderen. */
function ListMenu({ option, onRename, onColor, onDelete }: { option: Option; onRename: (name: string) => void; onColor: (c: Color) => void; onDelete: () => void }) {
  const [name, setName] = useState(option.name);
  return (
    <div className="tt-list-edit">
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
        value={name}
        aria-label="Naam van de lijst"
        onChange={(e) => setName(e.target.value)}
        onBlur={() => onRename(name)}
        onKeyDown={(e) => e.key === "Enter" && onRename(name)}
      />
      <div className="tt-colors" role="group" aria-label="Kleur">
        {COLORS.map((c) => (
          <button key={c} type="button" className={`tt-color c-${c}` + (option.color === c ? " on" : "")} title={COLOR_LABELS[c]} aria-label={COLOR_LABELS[c]} aria-pressed={option.color === c} onClick={() => onColor(c)} />
        ))}
      </div>
      <button type="button" className="btn ghost small danger" onClick={onDelete}>
        <Trash2 aria-hidden /> Lijst verwijderen
      </button>
    </div>
  );
}

/** Titel van de notitie: opslaan bij verlaten of Enter (dan door naar de tekst). */
function NoteTitle({ row, editable, autoFocus, onSave, onEnter }: { row: Row; editable: boolean; autoFocus: boolean; onSave: (title: string) => void; onEnter: () => void }) {
  const [title, setTitle] = useState(row.title);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setTitle(row.title);
  }, [row.title]);
  const save = () => {
    const t = title.trim();
    if (t !== row.title) onSave(t);
  };
  if (!editable) return <h1 className="tt-title">{row.title || "Naamloos"}</h1>;
  return (
    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
      className="tt-title"
      value={title}
      autoFocus={autoFocus}
      placeholder="Titel"
      aria-label="Titel van de notitie"
      onFocus={() => (focused.current = true)}
      onChange={(e) => setTitle(e.target.value)}
      onBlur={() => {
        focused.current = false;
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "ArrowDown") {
          e.preventDefault();
          save();
          onEnter();
        }
      }}
    />
  );
}
