"use client";

import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownUp, ChevronDown, ChevronLeft, ExternalLink, Inbox, NotebookText, Pin, PinOff, Plus, Search, Trash2 } from "lucide-react";
import { newId, noteListProperty, notePinProperty, PIN_PROPERTY_NAME, type DbSchema, type Option, type Row } from "@/lib/db-model";
import { openNote, refreshNotePreviews } from "@/app/actions";
import { EditorLoader } from "@/components/editor/EditorLoader";
import { EditorSkeleton } from "@/components/Skeletons";
import { useDbExt } from "./context";
import type { ViewProps } from "./views";

/**
 * TickTick-weergave voor notities: links de lijsten (opties van een keuzeveld), in het midden de notities met
 * vastgezette bovenaan, rechts de gekozen notitie in de editor. Alles in de browser gefilterd en gesorteerd, dus
 * wisselen tussen lijsten en zoeken is direct; alleen het openen van een notitie haalt het document op.
 */

type ListKey = "all" | "pinned" | "none" | string;
type Sort = "updated" | "created" | "title";

const SORT_LABELS: Record<Sort, string> = { updated: "Laatst bewerkt", created: "Laatst gemaakt", title: "Naam (A–Z)" };
const SORT_ORDER: Sort[] = ["updated", "created", "title"];
const KEY = (databaseId: string) => `homebase:ticktick:${databaseId}`;
const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

/** "23 nov 2026", zoals in TickTick; vandaag als tijd. */
function noteDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function readStored(databaseId: string): { list?: ListKey; sort?: Sort; selected?: string } {
  try {
    return JSON.parse(localStorage.getItem(KEY(databaseId)) ?? "{}");
  } catch {
    return {};
  }
}

interface NoteState {
  id: string;
  state: string | null;
  editable: boolean;
  userName: string;
  userId: string;
}

export function TickTickView({ api, schema, view, rows, editable, previews }: ViewProps & { previews?: Record<string, string> }) {
  const ext = useDbExt();
  const listProp = noteListProperty(schema, view);
  const pinProp = notePinProperty(schema);
  const options: Option[] = listProp?.options ?? [];

  const [list, setList] = useState<ListKey>("all");
  const [sort, setSort] = useState<Sort>("updated");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [draft, setDraft] = useState("");
  const [newList, setNewList] = useState<string | null>(null);
  const [livePreviews, setLivePreviews] = useState<Record<string, string>>(previews ?? {});
  const [note, setNote] = useState<NoteState | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => setLivePreviews(previews ?? {}), [previews]);

  // Laatst gekozen lijst, sortering en notitie onthouden (per database, in deze browser).
  useEffect(() => {
    const s = readStored(ext.databaseId);
    if (s.list) setList(s.list);
    if (s.sort && SORT_ORDER.includes(s.sort)) setSort(s.sort);
    if (s.selected && window.matchMedia("(min-width: 900px)").matches) setSelectedId(s.selected);
  }, [ext.databaseId]);
  useEffect(() => {
    try {
      localStorage.setItem(KEY(ext.databaseId), JSON.stringify({ list, sort, selected: selectedId ?? undefined }));
    } catch {
      /* geen opslag beschikbaar */
    }
  }, [ext.databaseId, list, sort, selectedId]);

  const isPinned = useCallback((r: Row) => Boolean(pinProp && r.props[pinProp.id] === true), [pinProp]);
  const listOf = useCallback((r: Row) => (listProp ? (r.props[listProp.id] as string | null | undefined) ?? null : null), [listProp]);

  // Tellers per lijst, over alle notities (los van de zoekopdracht).
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length, pinned: 0, none: 0 };
    for (const r of rows) {
      if (isPinned(r)) c.pinned++;
      const l = listOf(r);
      if (l && options.some((o) => o.id === l)) c[l] = (c[l] ?? 0) + 1;
      else c.none++;
    }
    return c;
  }, [rows, isPinned, listOf, options]);

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const inList = rows.filter((r) => {
      if (list === "pinned") return isPinned(r);
      if (list === "none") {
        const l = listOf(r);
        return !l || !options.some((o) => o.id === l);
      }
      if (list !== "all") return listOf(r) === list;
      return true;
    });
    const found = q ? inList.filter((r) => r.title.toLowerCase().includes(q) || (livePreviews[r.id] ?? "").toLowerCase().includes(q)) : inList;
    const sorted = [...found].sort((a, b) =>
      sort === "title"
        ? (a.title || "").localeCompare(b.title || "", "nl", { sensitivity: "base" })
        : sort === "created"
          ? b.createdAt.localeCompare(a.createdAt)
          : b.updatedAt.localeCompare(a.updatedAt),
    );
    return { pinned: list === "pinned" ? sorted : sorted.filter(isPinned), rest: list === "pinned" ? [] : sorted.filter((r) => !isPinned(r)) };
  }, [rows, list, deferredQuery, sort, isPinned, listOf, options, livePreviews]);
  const ordered = useMemo(() => [...(pinnedOpen ? visible.pinned : []), ...visible.rest], [visible, pinnedOpen]);

  const selected = rows.find((r) => r.id === selectedId) ?? null;

  // Notitie openen: document ophalen. Bij wisselen de voorvertoningen bijwerken, want de editor slaat zelf op.
  const lastOpened = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedId) {
      setNote(null);
      return;
    }
    let cancelled = false;
    setNoteError(null);
    if (lastOpened.current && lastOpened.current !== selectedId) {
      void refreshNotePreviews(ext.databaseId).then((p) => !cancelled && setLivePreviews(p), () => {});
    }
    lastOpened.current = selectedId;
    openNote(selectedId).then(
      (n) => !cancelled && setNote({ id: selectedId, ...n }),
      () => !cancelled && setNoteError("Deze notitie kon niet geopend worden."),
    );
    return () => {
      cancelled = true;
    };
  }, [selectedId, ext.databaseId]);

  const select = (id: string | null) => setSelectedId(id);

  const addNote = async (title: string) => {
    const props: Record<string, unknown> = {};
    if (listProp && list !== "all" && list !== "pinned" && list !== "none") props[listProp.id] = list;
    const row = await api.addRow({ title, props: props as Row["props"] });
    if (row) select(row.id);
  };

  /** Vastzetten maakt het vinkje "Vastgezet" aan als het nog niet bestaat (alleen wie velden mag aanpassen). */
  const togglePin = async (row: Row) => {
    let prop = pinProp;
    if (!prop) {
      if (!ext.schemaEditable) return;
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

  const addList = (name: string) => {
    const clean = name.trim();
    if (!clean || !listProp) return;
    const existing = options.find((o) => o.name.toLowerCase() === clean.toLowerCase());
    const option = existing ?? api.createOption(listProp.id, clean);
    if (option) setList(option.id);
  };

  const remove = (row: Row) => {
    const i = ordered.findIndex((r) => r.id === row.id);
    const next = ordered[i + 1] ?? ordered[i - 1] ?? null;
    void api.removeRow(row.id);
    select(next && next.id !== row.id ? next.id : null);
  };

  // Pijltjes omhoog en omlaag in de lijst kiezen de vorige of volgende notitie.
  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if ((e.target as HTMLElement).closest("input")) return;
    e.preventDefault();
    const i = ordered.findIndex((r) => r.id === selectedId);
    const next = ordered[e.key === "ArrowDown" ? Math.min(ordered.length - 1, i + 1) : Math.max(0, i - 1)];
    if (next) {
      select(next.id);
      listRef.current?.querySelector<HTMLElement>(`[data-note="${next.id}"]`)?.focus();
    }
  };

  const listTitle =
    list === "all" ? "Alle notities" : list === "pinned" ? "Vastgezet" : list === "none" ? "Zonder lijst" : (options.find((o) => o.id === list)?.name ?? "Alle notities");
  const colorOf = (o: Option) => o.color ?? "gray";

  const item = (r: Row) => {
    const l = listOf(r);
    const opt = options.find((o) => o.id === l);
    return (
      <li key={r.id}>
        <button
          type="button"
          data-note={r.id}
          className={"tt-note" + (r.id === selectedId ? " active" : "")}
          onClick={() => select(r.id)}
          aria-current={r.id === selectedId ? "true" : undefined}
        >
          <span className="tt-note-title">
            <NotebookText aria-hidden className="tt-note-icon" />
            <span>{r.title || "Naamloos"}</span>
            {isPinned(r) && <Pin aria-label="Vastgezet" className="tt-pin-mark" />}
          </span>
          {livePreviews[r.id] && <span className="tt-note-preview">{livePreviews[r.id]}</span>}
          <span className="tt-note-meta">
            {noteDate(sort === "created" ? r.createdAt : r.updatedAt)}
            {opt && list === "all" && <span className={`tt-dot c-${colorOf(opt)}`} aria-hidden />}
            {opt && list === "all" && <span>{opt.name}</span>}
          </span>
        </button>
      </li>
    );
  };

  const sideItem = (key: ListKey, label: string, icon: React.ReactNode, count: number | undefined) => (
    <li key={key}>
      <button type="button" className={"tt-list" + (list === key ? " active" : "")} onClick={() => setList(key)} aria-current={list === key ? "true" : undefined}>
        {icon}
        <span className="tt-list-name">{label}</span>
        <span className="tt-count">{count || ""}</span>
      </button>
    </li>
  );

  return (
    <div className={"tt" + (selected ? " tt-has-note" : "")}>
      <nav className="tt-side" aria-label="Lijsten">
        <ul>
          {sideItem("all", "Alle notities", <Inbox aria-hidden className="tt-list-icon" />, counts.all)}
          {sideItem("pinned", "Vastgezet", <Pin aria-hidden className="tt-list-icon" />, counts.pinned)}
        </ul>
        <p className="tt-side-head">{listProp ? `Lijsten (${listProp.name})` : "Lijsten"}</p>
        <ul>
          {options.map((o) => sideItem(o.id, o.name || "Naamloos", <span className={`tt-dot c-${colorOf(o)}`} aria-hidden />, counts[o.id]))}
          {counts.none > 0 && sideItem("none", "Zonder lijst", <span className="tt-dot tt-dot-empty" aria-hidden />, counts.none)}
        </ul>
        {!listProp && <p className="muted tt-hint">Voeg een veld van het type Keuze toe; de opties worden je lijsten.</p>}
        {listProp && ext.schemaEditable && editable &&
          (newList === null ? (
            <button type="button" className="btn ghost small tt-add-list" onClick={() => setNewList("")}><Plus aria-hidden /> Lijst</button>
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
          <h2>{listTitle}</h2>
          <button
            type="button"
            className="btn ghost small"
            title={`Sorteren: ${SORT_LABELS[sort]}`}
            aria-label={`Sorteren: ${SORT_LABELS[sort]}. Klik voor de volgende sortering.`}
            onClick={() => setSort(SORT_ORDER[(SORT_ORDER.indexOf(sort) + 1) % SORT_ORDER.length])}
          >
            <ArrowDownUp aria-hidden /> <span className="tt-sort-label">{SORT_LABELS[sort]}</span>
          </button>
        </div>
        {editable && (
          <form
            className="tt-add"
            onSubmit={(e) => {
              e.preventDefault();
              const t = draft.trim();
              if (!t) return;
              setDraft("");
              void addNote(t);
            }}
          >
            <Plus aria-hidden className="tt-add-icon" />
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
              className="tt-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={list !== "all" && list !== "pinned" && list !== "none" ? `Notitie toevoegen aan "${listTitle}"` : "Notitie toevoegen"}
              aria-label="Notitie toevoegen (Enter)"
            />
          </form>
        )}
        <label className="tt-search">
          <Search aria-hidden className="tt-add-icon" />
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
            className="tt-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Zoeken in titel en tekst"
            aria-label="Zoeken in notities"
          />
        </label>
        <div className="tt-notes" ref={listRef}>
          {visible.pinned.length > 0 && list !== "pinned" && (
            <>
              <button type="button" className="tt-group" onClick={() => setPinnedOpen((o) => !o)} aria-expanded={pinnedOpen}>
                <ChevronDown aria-hidden className={"tt-chevron" + (pinnedOpen ? "" : " closed")} />
                <Pin aria-hidden className="tt-group-icon" /> Vastgezet <span className="tt-count">{visible.pinned.length}</span>
              </button>
              {pinnedOpen && <ul>{visible.pinned.map(item)}</ul>}
            </>
          )}
          {list === "pinned" ? <ul>{visible.pinned.map(item)}</ul> : visible.rest.length > 0 && (
            <>
              {visible.pinned.length > 0 && <p className="tt-group tt-group-static">Notities <span className="tt-count">{visible.rest.length}</span></p>}
              <ul>{visible.rest.map(item)}</ul>
            </>
          )}
          {!visible.pinned.length && !visible.rest.length && (
            <p className="muted tt-empty">{query ? "Geen notities gevonden." : list === "pinned" ? "Nog niets vastgezet." : "Nog geen notities in deze lijst."}</p>
          )}
        </div>
      </section>

      <section className="tt-detail" aria-label="Notitie">
        {!selected ? (
          <p className="muted tt-empty tt-empty-detail">Kies een notitie, of voeg er een toe.</p>
        ) : (
          <>
            <div className="tt-detail-bar">
              <button type="button" className="btn ghost small tt-back" onClick={() => select(null)} aria-label="Terug naar de lijst">
                <ChevronLeft aria-hidden />
              </button>
              {listProp && (
                <select
                  className="tt-select"
                  aria-label="Lijst"
                  value={listOf(selected) ?? ""}
                  disabled={!editable}
                  onChange={(e) => moveToList(selected, e.target.value || null)}
                >
                  <option value="">Zonder lijst</option>
                  {options.map((o) => <option key={o.id} value={o.id}>{o.name || "Naamloos"}</option>)}
                </select>
              )}
              <span className="muted tt-detail-date">Bewerkt {noteDate(selected.updatedAt)}</span>
              {editable && (pinProp || ext.schemaEditable) && (
                <button type="button" className="btn ghost small" onClick={() => void togglePin(selected)} aria-pressed={isPinned(selected)} title={isPinned(selected) ? "Losmaken" : "Vastzetten"}>
                  {isPinned(selected) ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                  <span className="tt-btn-label">{isPinned(selected) ? "Losmaken" : "Vastzetten"}</span>
                </button>
              )}
              <Link href={`/p/${selected.id}`} className="btn ghost small" title="Openen als pagina" aria-label="Openen als pagina">
                <ExternalLink aria-hidden />
              </Link>
              {editable && (
                <button type="button" className="btn ghost small" onClick={() => remove(selected)} title="Naar de prullenbak" aria-label="Notitie naar de prullenbak">
                  <Trash2 aria-hidden />
                </button>
              )}
            </div>
            <NoteTitle key={`t-${selected.id}`} row={selected} editable={editable} onSave={(title) => api.updateRow(selected.id, { title })} />
            {noteError ? (
              <p className="db-error">{noteError}</p>
            ) : note && note.id === selected.id ? (
              <div className="tt-editor">
                <EditorLoader key={note.id} pageId={note.id} initialState={note.state} editable={note.editable && editable} userName={note.userName} userId={note.userId} template={null} />
              </div>
            ) : (
              <EditorSkeleton />
            )}
          </>
        )}
      </section>
    </div>
  );
}

/** Titel van de notitie: opslaan bij verlaten of Enter. */
function NoteTitle({ row, editable, onSave }: { row: Row; editable: boolean; onSave: (title: string) => void }) {
  const [title, setTitle] = useState(row.title);
  useEffect(() => setTitle(row.title), [row.title]);
  const save = () => {
    const t = title.trim();
    if (t !== row.title) onSave(t);
  };
  if (!editable) return <h1 className="tt-title">{row.title || "Naamloos"}</h1>;
  return (
    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
      className="tt-title"
      value={title}
      placeholder="Naamloos"
      aria-label="Titel van de notitie"
      onChange={(e) => setTitle(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          save();
          (document.querySelector(".tt-editor .bn-editor") as HTMLElement | null)?.focus();
        }
      }}
    />
  );
}
