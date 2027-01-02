"use client";

import { RowLink, RowLinks } from "@/components/Preload";
import { t } from "@/lib/teksten";
import { memo, useMemo, useRef, useState } from "react";
import { useNearViewport } from "@/components/useNearViewport";
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import {
  diffDays,
  shiftDate,
  addDays,
  dayKey,
  calendarItems,
  defaultsFromView,
  groupRows,
  valueForGroup,
  weekStart,
  type Context,
  type DateValue,
  type DbSchema,
  type Property,
  type Props,
  type Row,
  type View,
} from "@/lib/db-model";
import { Cell, Chip, ValueDisplay, formatDay, type People } from "./cells";
import { AddPropertyButton, PropertyHeader } from "./menus";
import type { DatabaseApi } from "./useDatabase";
import { CommentCount } from "./CommentCount";
import { useDbExt } from "./context";
import { updateDatabaseRow } from "@/app/actions";
import { ItemLink } from "@/components/ItemPanel";
import { calendarEvents, eventsOn, narrowRows, type CalendarEvent, type CalendarSource, type Narrow } from "@/lib/calendar-block";
import { useCalendarBoards, type Loaded } from "./CalendarSources";
import { ViewTools } from "./toolbar-slot";

export interface ViewProps {
  api: DatabaseApi;
  schema: DbSchema;
  view: View;
  rows: Row[];
  people: People;
  editable: boolean;
  ctx: Context;
}

const DRAG_TYPE = "application/x-homebase-row";

const loadedTitle = (loaded: Loaded, id: string) => {
  const d = loaded[id];
  return d && d !== "error" ? d.title : "";
};

function visibleProps(schema: DbSchema, view: View) {
  const ids = view.visible ?? schema.properties.map((p) => p.id);
  return ids.map((id) => schema.properties.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
}

/** Invoerveld voor een nieuwe rij: Enter maakt hem aan, Escape annuleert. */
function NewRowInput({ onCreate, onCancel, placeholder = "Naam…" }: { onCreate: (title: string) => void; onCancel: () => void; placeholder?: string }) {
  const [title, setTitle] = useState("");
  return (
    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
      className="cell-input new-row-input"
      autoFocus
      value={title}
      placeholder={placeholder}
      aria-label="Naam van het nieuwe item"
      onChange={(e) => setTitle(e.target.value)}
      onBlur={() => (title.trim() ? onCreate(title.trim()) : onCancel())}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (title.trim()) onCreate(title.trim());
          setTitle("");
        }
        if (e.key === "Escape") onCancel();
      }}
    />
  );
}

function TitleCell({ row, editable, onRename }: { row: Row; editable: boolean; onRename: (t: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.title);
  return (
    <div className="title-cell">
      {editing ? (
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
          className="cell-input"
          autoFocus
          value={draft}
          aria-label="Naam"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false);
            if (draft !== row.title) onRename(draft);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setDraft(row.title);
              setEditing(false);
            }
          }}
        />
      ) : (
        <>
          <RowLink id={row.id} className="row-link">{row.title || t("item.naamloos")}</RowLink>
          <CommentCount rowId={row.id} />
          {editable && (
            <button type="button" className="icon-btn rename" aria-label={`${row.title || "Naamloos"} hernoemen`} onClick={() => { setDraft(row.title); setEditing(true); }}>
              <Pencil aria-hidden />
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Tabel
// ---------------------------------------------------------------------------------------------

export function TableView({ api, schema, view, rows, people, editable, ctx }: ViewProps) {
  const ext = useDbExt();
  const props = visibleProps(schema, view);
  const [adding, setAdding] = useState<string | null>(null);
  const groupProp = view.groupBy ? schema.properties.find((p) => p.id === view.groupBy) : undefined;
  const groups = groupProp ? groupRows(rows, groupProp, Object.fromEntries(people.map((p) => [p.id, p.name]))).filter((g) => g.rows.length || g.key) : null;

  const create = (title: string, extra: Props = {}) => {
    void api.addRow({ title, props: { ...defaultsFromView(view, schema, ctx), ...extra } });
  };

  const renderRows = (list: Row[]) =>
    list.map((row) => (
      <tr key={row.id} className={ext.colorOf(row) ? `row-tint t-${ext.colorOf(row)}` : undefined}>
        <td className="col-title">
          <TitleCell row={row} editable={editable} onRename={(title) => api.updateRow(row.id, { title })} />
        </td>
        {props.map((p) => (
          <td key={p.id} className={`col-${p.type}`}>
            <Cell
              rowId={row.id}
              property={p}
              value={row.props[p.id] ?? null}
              people={people}
              editable={editable}
              onChange={(value) => api.updateRow(row.id, { props: { [p.id]: value } })}
              // Vergrendeld zonder volledige toegang: geen nieuwe keuzes (de server weigert ze ook).
              onCreateOption={ext.schemaEditable ? (name) => api.createOption(p.id, name) : undefined}
            />
          </td>
        ))}
        <td className="col-actions">
          {editable && (
            <button type="button" className="icon-btn" aria-label={`${row.title || "Naamloos"} verwijderen`} title="Naar prullenbak" onClick={() => api.removeRow(row.id)}>
              <Trash2 aria-hidden />
            </button>
          )}
        </td>
      </tr>
    ));

  const addRowLine = (key: string, extra: Props = {}) =>
    editable && (
      <tr className="add-row">
        <td colSpan={props.length + 2}>
          {adding === key ? (
            <NewRowInput onCreate={(t) => create(t, extra)} onCancel={() => setAdding(null)} />
          ) : (
            <button type="button" className="btn ghost small" onClick={() => setAdding(key)}><Plus aria-hidden /> Nieuw</button>
          )}
        </td>
      </tr>
    );

  return (
    <RowLinks className="tablewrap db-table-wrap">
      <table className="db-table">
        <thead>
          <tr>
            <th className="col-title"><span className="th-label">Naam</span></th>
            {props.map((p) => (
              <th key={p.id}>
                <PropertyHeader property={p} schema={schema} view={view} editable={ext.schemaEditable} onSave={api.saveSchema} />
              </th>
            ))}
            <th className="col-actions">{ext.schemaEditable && <AddPropertyButton schema={schema} view={view} onSave={api.saveSchema} />}</th>
          </tr>
        </thead>
        {groups ? (
          groups.map((g) => (
            <tbody key={g.key}>
              <tr className="group-row">
                <td colSpan={props.length + 2}>
                  <Chip option={{ name: g.label, color: g.color }} /> <span className="muted">{g.rows.length}</span>
                </td>
              </tr>
              {renderRows(g.rows)}
              {addRowLine(`g:${g.key}`, groupProp ? { [groupProp.id]: valueForGroup(groupProp, g.key, null) } : {})}
            </tbody>
          ))
        ) : (
          <tbody>
            {renderRows(rows)}
            {addRowLine("all")}
          </tbody>
        )}
      </table>
      {!rows.length && !editable && <p className="muted empty-db">Nog niets hier.</p>}
    </RowLinks>
  );
}

// ---------------------------------------------------------------------------------------------
// Bord
// ---------------------------------------------------------------------------------------------

const CARDS_PER_BATCH = 12;

interface CardProps {
  rows: Row[];
  properties: Property[];
  people: People;
  editable: boolean;
  defer: boolean;
}

/** Houd alle titels, links en sleepdoelen bereikbaar. Maak de vaak zware veldweergaven
 * in lange kolommen pas aan als de kaarten in de buurt van het scherm komen. */
function Cards({ rows, properties, people, editable, defer }: CardProps) {
  const ext = useDbExt();
  const { pending, placeholder, reveal } = useNearViewport(defer, "350px 280px");
  return (
    <div className="board-cards" ref={placeholder} onFocusCapture={pending ? reveal : undefined}>
      {rows.map((row) => {
        const color = ext.colorOf(row);
        const fields = properties.filter(p => filled(row.props[p.id]));
        return (
          <article
            key={row.id}
            className={"card" + (color ? ` row-tint t-${color}` : "")}
            draggable={editable}
            // De normale binnenruimte plus circa 22px en de tussenruimte van 6px per veld.
            style={pending ? { paddingBottom: 10 + fields.length * 28 } : undefined}
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.setData(DRAG_TYPE, row.id);
              e.dataTransfer.effectAllowed = "move";
            }}
          >
            <RowLink id={row.id} className="card-title" draggable={false}>{row.title || t("item.naamloos")}</RowLink>
            {!pending && fields.map(p => (
              <div key={p.id} className="card-prop">
                <ValueDisplay property={p} value={row.props[p.id] ?? null} people={people} />
              </div>
            ))}
          </article>
        );
      })}
    </div>
  );
}

const ColumnCards = memo(function ColumnCards({ rows, defer, ...props }: CardProps) {
  const batches = [];
  for (let i = 0; i < rows.length; i += CARDS_PER_BATCH) {
    batches.push(<Cards key={i} {...props} rows={rows.slice(i, i + CARDS_PER_BATCH)} defer={defer && i > 0} />);
  }
  return batches;
});

export function BoardView({ api, schema, view, rows, people, editable, ctx }: ViewProps) {
  const groupProp = schema.properties.find((p) => p.id === view.groupBy);
  const [adding, setAdding] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const groups = useMemo(() => {
    if (!groupProp) return [];
    // Archiefgroepen staan alleen in het archief.
    const archived = new Set((groupProp.options ?? []).filter((o) => o.archive).map((o) => o.id));
    return groupRows(rows, groupProp, Object.fromEntries(people.map((p) => [p.id, p.name]))).filter((g) => (g.key || g.rows.length) && !archived.has(g.key));
  }, [rows, groupProp, people]);
  const cardProps = useMemo(() => visibleProps(schema, view).filter((p) => p.id !== view.groupBy), [schema, view]);
  if (!groupProp) return <p className="muted empty-db">Kies bij Weergave een kolom (Keuze of Status) voor de kolommen.</p>;

  return (
    <RowLinks className="board">
      {groups.map((g) => (
        <section
          key={g.key}
          className={"board-col" + (over === g.key ? " drop-over" : "")}
          aria-label={g.label}
          onDragOver={(e) => {
            if (!editable || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            e.stopPropagation();
            setOver(g.key);
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => {
            const rowId = e.dataTransfer.getData(DRAG_TYPE);
            setOver(null);
            if (!rowId) return;
            e.preventDefault();
            e.stopPropagation();
            const row = rows.find((r) => r.id === rowId);
            if (row) api.updateRow(rowId, { props: { [groupProp.id]: valueForGroup(groupProp, g.key, row.props[groupProp.id] ?? null) } });
          }}
        >
          <header className="board-head">
            <Chip option={{ name: g.label, color: g.color }} /> <span className="muted">{g.rows.length}</span>
          </header>
          <ColumnCards rows={g.rows} properties={cardProps} people={people} editable={editable} defer={rows.length > 100} />
          {editable &&
            (adding === g.key ? (
              <NewRowInput
                onCreate={(title) =>
                  void api.addRow({
                    title,
                    props: { ...defaultsFromView(view, schema, ctx), [groupProp.id]: valueForGroup(groupProp, g.key, null) },
                  })
                }
                onCancel={() => setAdding(null)}
              />
            ) : (
              <button type="button" className="btn ghost small" onClick={() => setAdding(g.key)}><Plus aria-hidden /> Nieuw</button>
            ))}
        </section>
      ))}
    </RowLinks>
  );
}

// ---------------------------------------------------------------------------------------------
// Lijst en galerij
// ---------------------------------------------------------------------------------------------

function filled(v: unknown) {
  return !(v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && !v.length));
}

/** Lijst: één regel per rij, met de zichtbare velden rechts. Rustig, voor notities en ideeën. */
export function ListView({ api, schema, view, rows, people, editable, ctx }: ViewProps) {
  const ext = useDbExt();
  const [adding, setAdding] = useState(false);
  const props = visibleProps(schema, view);
  return (
    <RowLinks className="db-list">
      <ul>
        {rows.map((row) => (
          <li key={row.id} className={ext.colorOf(row) ? `row-tint t-${ext.colorOf(row)}` : undefined}>
            <RowLink id={row.id} className="db-list-title">{row.title || t("item.naamloos")}</RowLink>
            <span className="db-list-props">
              {props.map((p) => (filled(row.props[p.id]) ? <ValueDisplay key={p.id} property={p} value={row.props[p.id] ?? null} people={people} /> : null))}
            </span>
          </li>
        ))}
      </ul>
      {!rows.length && !editable && <p className="muted empty-db">Nog niets hier.</p>}
      {editable &&
        (adding ? (
          <NewRowInput onCreate={(title) => void api.addRow({ title, props: defaultsFromView(view, schema, ctx) })} onCancel={() => setAdding(false)} />
        ) : (
          <button type="button" className="btn ghost small" onClick={() => setAdding(true)}><Plus aria-hidden /> Nieuw</button>
        ))}
    </RowLinks>
  );
}

/** Galerij: kaarten in een raster, met de velden onder de titel. */
export function GalleryView({ api, schema, view, rows, people, editable, ctx }: ViewProps) {
  const ext = useDbExt();
  const [adding, setAdding] = useState(false);
  const props = visibleProps(schema, view);
  return (
    <RowLinks className="gallery">
      {rows.map((row) => (
        <article key={row.id} className={"card gallery-card" + (ext.colorOf(row) ? ` row-tint t-${ext.colorOf(row)}` : "")}>
          <RowLink id={row.id} className="card-title">{row.title || t("item.naamloos")}</RowLink>
          {props.map((p) =>
            filled(row.props[p.id]) ? (
              <div key={p.id} className="card-prop">
                <span className="card-prop-label">{p.name}</span>
                <ValueDisplay property={p} value={row.props[p.id] ?? null} people={people} />
              </div>
            ) : null,
          )}
        </article>
      ))}
      {editable && (
        <div className="card gallery-card gallery-add">
          {adding ? (
            <NewRowInput onCreate={(title) => void api.addRow({ title, props: defaultsFromView(view, schema, ctx) })} onCancel={() => setAdding(false)} />
          ) : (
            <button type="button" className="btn ghost small" onClick={() => setAdding(true)}><Plus aria-hidden /> Nieuw</button>
          )}
        </div>
      )}
    </RowLinks>
  );
}

// ---------------------------------------------------------------------------------------------
// Kalender
// ---------------------------------------------------------------------------------------------

const WEEKDAYS = ["ma", "di", "wo", "do", "vr", "za", "zo"];
const MONTH_NAMES = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

function weekNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((date.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

const NO_SOURCES: CalendarSource[] = [];

export function CalendarView({ api, schema, view, rows, editable, ctx, narrow }: ViewProps & {
  narrow?: Narrow;
}) {
  // Andere borden in deze kalender (issue 69): de originele items, met jouw rechten op dat bord.
  const sources = view.calendarSources ?? NO_SOURCES;
  const { loaded, reload } = useCalendarBoards(sources);
  const extra = useMemo(() => {
    const boards = sources.flatMap((source) => {
      const d = loaded[source.databaseId];
      return d && d !== "error" ? [{ source, id: d.id, title: d.title, schema: d.schema, rows: narrow ? narrowRows(d.rows, d.schema, d.id, narrow) : d.rows, people: d.names, canEdit: d.canEdit }] : [];
    });
    return calendarEvents(boards, { colorBy: "board", label: "none", ctx });
  }, [sources, loaded, narrow, ctx]);
  const failed = sources.filter((s) => loaded[s.databaseId] === "error").length;
  const draggingExtra = useRef<CalendarEvent | null>(null);
  const moveExtra = async (ev: CalendarEvent, day: string) => {
    if (!ev.moveProperty || day === ev.start) return;
    try {
      await updateDatabaseRow(ev.rowId, { props: { [ev.moveProperty]: shiftDate(ev.value, "move", diffDays(ev.start, day)) } });
    } catch {
      api.setError(t("kalenderblok.verzetFout"));
    }
    void reload(ev.databaseId);
  };
  const dateProp = schema.properties.find((p) => p.id === view.dateProperty);
  const range = view.calendarRange ?? "month";
  const showWeekends = view.showWeekends !== false;
  const [anchor, setAnchor] = useState(ctx.today);
  const [adding, setAdding] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dragging = useRef<string | null>(null);

  const days = useMemo(() => {
    let start: string;
    let count: number;
    if (range === "week") {
      start = weekStart(anchor);
      count = 7;
    } else {
      const first = anchor.slice(0, 8) + "01";
      start = weekStart(first);
      const [y, m] = anchor.split("-").map(Number);
      const last = dayKey(new Date(y, m, 0));
      const end = addDays(weekStart(last), 6);
      count = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000) + 1;
    }
    const all = Array.from({ length: count }, (_, i) => addDays(start, i));
    return showWeekends ? all : all.filter((_, i) => i % 7 < 5);
  }, [anchor, range, showWeekends]);

  const { byDay, undated } = useMemo(() => calendarItems(rows, dateProp?.id ?? "", days), [rows, dateProp, days]);
  if (!dateProp) return <p className="muted empty-db">Kies bij Weergave een datumkolom voor de kalender.</p>;

  const step = (dir: number) => {
    if (range === "week") setAnchor(addDays(anchor, 7 * dir));
    else {
      const [y, m] = anchor.split("-").map(Number);
      setAnchor(dayKey(new Date(y, m - 1 + dir, 1)));
    }
  };
  const [ay, am] = anchor.split("-").map(Number);
  const label = range === "week" ? `Week ${weekNumber(weekStart(anchor))} · ${MONTH_NAMES[am - 1]} ${ay}` : `${MONTH_NAMES[am - 1]} ${ay}`;

  const moveTo = (rowId: string, day: string) => {
    const row = rows.find((r) => r.id === rowId);
    const v = row?.props[dateProp.id] as DateValue | null;
    if (!row || !v) return;
    const oldDay = v.start.slice(0, 10);
    const shift = Math.round((new Date(day).getTime() - new Date(oldDay).getTime()) / 86400000);
    const move = (s: string) => addDays(s.slice(0, 10), shift) + s.slice(10);
    api.updateRow(rowId, { props: { [dateProp.id]: { start: move(v.start), ...(v.end ? { end: move(v.end) } : {}) } } });
  };

  const cols = showWeekends ? 7 : 5;
  return (
    <RowLinks className={`calendar cal-${range}`}>
      <ViewTools
        fallback={(tools) => (
          <div className="cal-bar">
            <strong className="cal-label">{label}</strong>
            {tools}
          </div>
        )}
      >
        <div className="row">
          <strong className="cal-label in-toolbar">{label}</strong>
          <button type="button" className="btn ghost small" aria-label={range === "week" ? "Vorige week" : "Vorige maand"} onClick={() => step(-1)}><ChevronLeft aria-hidden /></button>
          <button type="button" className="btn ghost small" onClick={() => setAnchor(ctx.today)}>Vandaag</button>
          <button type="button" className="btn ghost small" aria-label={range === "week" ? "Volgende week" : "Volgende maand"} onClick={() => step(1)}><ChevronRight aria-hidden /></button>
        </div>
      </ViewTools>
      <div className="cal-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {WEEKDAYS.slice(0, cols).map((d) => (
          <div key={d} className="cal-weekday">{d}</div>
        ))}
        {days.map((day) => {
          const items = byDay.get(day)!;
          const inMonth = range === "week" || day.slice(5, 7) === anchor.slice(5, 7);
          return (
            <div
              key={day}
              className={"cal-day" + (day === ctx.today ? " today" : "") + (inMonth ? "" : " other-month") + (over === day ? " drop-over" : "")}
              onDragOver={(e) => {
                if (!draggingExtra.current && (!editable || !dragging.current)) return;
                e.preventDefault();
                e.stopPropagation();
                setOver(day);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setOver(null);
                const other = draggingExtra.current;
                draggingExtra.current = null;
                if (other) return void moveExtra(other, day);
                const id = e.dataTransfer.getData(DRAG_TYPE) || dragging.current;
                dragging.current = null;
                if (id) moveTo(id, day);
              }}
            >
              <div className="cal-date">
                <span>{Number(day.slice(8))}{range === "week" ? ` ${MONTH_NAMES[Number(day.slice(5, 7)) - 1].slice(0, 3)}` : ""}</span>
                {editable && (
                  <button type="button" className="icon-btn cal-add" aria-label={`Nieuw op ${formatDay(day)}`} onClick={() => setAdding(day)}><Plus aria-hidden /></button>
                )}
              </div>
              {items.map((r) => {
                const v = r.props[dateProp.id] as DateValue;
                return (
                  <RowLink
                    key={r.id}
                    id={r.id}
                    className="cal-item"
                    draggable={editable}
                    onDragStart={(e) => {
                      e.stopPropagation();
                      dragging.current = r.id;
                      e.dataTransfer.setData(DRAG_TYPE, r.id);
                    }}
                    onDragEnd={() => (dragging.current = null)}
                  >
                    {v.start.length === 16 && v.start.slice(0, 10) === day && <span className="cal-time">{v.start.slice(11)}</span>}
                    {r.title || t("item.naamloos")}
                  </RowLink>
                );
              })}
              {eventsOn(extra.events, day).map((ev) => (
                <ItemLink
                  key={ev.key}
                  id={ev.rowId}
                  className={"cal-item calblock-item" + (ev.subitem ? " is-sub" : "")}
                  style={{ background: `var(--c-${ev.color}-bg)`, color: `var(--c-${ev.color}-fg)` }}
                  title={`${ev.title} | ${loadedTitle(loaded, ev.databaseId)}`}
                  draggable={!!ev.moveProperty}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    draggingExtra.current = ev;
                    e.dataTransfer.setData("text/plain", ev.title);
                  }}
                  onDragEnd={() => (draggingExtra.current = null)}
                >
                  {ev.time && ev.start === day && <span className="cal-time">{ev.time}</span>}
                  {ev.title}
                </ItemLink>
              ))}
              {adding === day && (
                <NewRowInput
                  onCreate={(title) => {
                    void api.addRow({ title, props: { ...defaultsFromView(view, schema, ctx), [dateProp.id]: { start: day } } });
                    setAdding(null);
                  }}
                  onCancel={() => setAdding(null)}
                />
              )}
            </div>
          );
        })}
      </div>
      {undated > 0 && <p className="muted cal-note">{undated} {undated === 1 ? "item heeft" : "items hebben"} geen datum en {undated === 1 ? "staat" : "staan"} niet in de kalender.</p>}
      {extra.legend.length > 0 && (
        <ul className="chart-legend calblock-legend">
          {extra.legend.map((l) => (
            <li key={l.key}>
              <span className="swatch" style={{ background: `var(--c-${l.color}-bg)`, border: `1px solid var(--c-${l.color}-fg)` }} aria-hidden />
              {l.label}
            </li>
          ))}
        </ul>
      )}
      {failed > 0 && <p className="muted cal-note">{t("kalenderblok.geenToegang", { aantal: failed })}</p>}
    </RowLinks>
  );
}
