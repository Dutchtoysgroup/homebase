"use client";

import { watchClock } from "@/lib/visible-interval";
import { awayLabel } from "@/lib/away-model";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { showToast } from "@/components/Toast";
import { relationChoices, type RelationChoice } from "@/lib/relation-picker-model";
import { addDatabaseRow } from "@/app/actions";
import { Check, FolderOpen, Link2, Mail, MapPin, Paperclip, Phone, Play, Plus, Search, Square } from "lucide-react";
import { kort, snelDagen } from "@/lib/datum";
import { isTypteken, VEEL_KEUZES } from "@/lib/raster-toetsen";
import { t } from "@/lib/teksten";
import { startTimerAction, stopTimerAction } from "@/app/actions";
import { formatDuration } from "@/lib/time-format";
import {
  COLOR_LABELS,
  formatNumberValue,
  isComputed,
  timelineProgress,
  describeFileValue,
  isFileLink,
  isDeadlineColumn,
  oneDeadline,
  type DateValue,
  type Option,
  type PropValue,
  type Property,
} from "@/lib/db-model";
import { formatId, rowIndex } from "@/lib/db-compute";
import { Popover } from "./Popover";
import { useLijstKeuze } from "./useLijstKeuze";
import { DateInput, TimeInput } from "@/components/DateInput";
import { useDbExt } from "./context";

export type People = { id: string; name: string; awayUntil?: string | null }[];

const peopleIndexCache = new WeakMap<People, Map<string, People[number]>>();
/** O(1)-opzoekkaart voor collega's, gecacht op de lijst-referentie. */
export function peopleIndex(people: People): Map<string, People[number]> {
  let map = peopleIndexCache.get(people);
  if (!map) {
    map = new Map(people.map((p) => [p.id, p]));
    peopleIndexCache.set(people, map);
  }
  return map;
}

let cachedToday = "";
let cachedTodayAt = 0;
let cachedYear = 0;
function todayAmsterdam(): string {
  const now = Date.now();
  if (!cachedToday || now - cachedTodayAt > 60_000) {
    const d = new Date(now);
    cachedToday = d.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
    cachedYear = Number(cachedToday.slice(0, 4));
    cachedTodayAt = now;
  }
  return cachedToday;
}
function currentYear(): number {
  const now = Date.now();
  if (!cachedYear || now - cachedTodayAt > 60_000) todayAmsterdam();
  return cachedYear;
}

// ---------------------------------------------------------------------------------------------
// Weergave
// ---------------------------------------------------------------------------------------------

export function Chip({ option }: { option: Pick<Option, "name" | "color"> }) {
  return (
    <span className={`chip c-${option.color}`} title={COLOR_LABELS[option.color]}>
      {option.name || "Naamloos"}
    </span>
  );
}

/** Een looptijd als balk die vol loopt met de verstreken tijd, zoals de Timeline-kolom in Monday. */
function TimelineBar({ value }: { value: DateValue }) {
  const today = todayAmsterdam();
  const { pct, days } = timelineProgress(value.start, value.end!, today);
  // Over de jaargrens (dec → jan): het jaartal erbij, zoals in Monday. Anders kort.
  const crosses = value.start.slice(0, 4) !== value.end!.slice(0, 4);
  const short = (s: string) => (crosses ? `${formatDay(s.slice(0, 10)).replace(/ \d{4}$/, "")} '${s.slice(2, 4)}` : formatDay(s.slice(0, 10)).replace(/ \d{4}$/, ""));
  return (
    <span className="lt-bar" style={{ "--p": `${pct}%` } as React.CSSProperties} title={`${formatDate(value)} · ${days === 1 ? "1 dag" : `${days} dagen`} · ${pct}% verstreken`}>
      <span className="lt-fill" aria-hidden />
      <span className="lt-text">{short(value.start)} – {short(value.end!)}</span>
    </span>
  );
}

/**
 * Keuzes op één regel: zoveel als er passen, de rest als "+2" (met de namen in de tooltip). Meet na elke
 * verandering van breedte; de chips die niet passen blijven onzichtbaar in de cel om ze te kunnen meten.
 */
function FitChips({ options }: { options: Option[] }) {
  const box = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(options.length);
  const key = options.map((o) => o.id).join(",");
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const avail = el.clientWidth;
      const chips = Array.from(el.querySelectorAll<HTMLElement>("[data-fit-chip]"));
      const GAP = 4;
      const BADGE = 38;
      let used = 0;
      let n = 0;
      for (let i = 0; i < chips.length; i++) {
        const w = chips[i]!.getBoundingClientRect().width;
        const rest = chips.length - i - 1;
        if (used + (i ? GAP : 0) + w + (rest ? GAP + BADGE : 0) > avail) break;
        used += (i ? GAP : 0) + w;
        n++;
      }
      // Altijd minstens één (die wordt dan afgekort).
      setShown(Math.max(n, Math.min(1, chips.length)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [key]);
  const hidden = options.slice(shown);
  return (
    <span ref={box} className="chips fit-chips">
      {options.map((o, i) => (
        <span key={o.id} data-fit-chip className={i >= shown ? "fit-chip is-out" : shown === 1 ? "fit-chip is-only" : "fit-chip"} aria-hidden={i >= shown || undefined}>
          <Chip option={o} />
        </span>
      ))}
      {hidden.length > 0 && (
        <span className="chip more-chip" title={hidden.map((o) => o.name).join(", ")} aria-label={`en nog ${hidden.length}: ${hidden.map((o) => o.name).join(", ")}`}>
          +{hidden.length}
        </span>
      )}
    </span>
  );
}

const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

export function formatDay(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  const sameYear = y === currentYear();
  const time = value.length === 16 ? ` ${value.slice(11)}` : "";
  return `${d} ${MONTHS[m - 1]}${sameYear ? "" : ` ${y}`}${time}`;
}

export function formatDate(v: DateValue | null): string {
  if (!v) return "";
  return v.end ? `${formatDay(v.start)} → ${formatDay(v.end)}` : formatDay(v.start);
}

/** Alleen tonen (bord, kalender, of zonder bewerkrechten). */
export function ValueDisplay({ property, value, people, fit }: { property: Property; value: PropValue; people: People; fit?: boolean }) {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) {
    return property.type === "checkbox" ? <input type="checkbox" checked={false} disabled aria-label={property.name} /> : null;
  }
  switch (property.type) {
    case "select":
    case "status": {
      const o = property.options?.find((x) => x.id === value);
      return o ? <Chip option={o} /> : null;
    }
    case "multiSelect": {
      const chosen = (value as string[]).flatMap((id) => property.options?.filter((x) => x.id === id) ?? []);
      if (fit) return <FitChips options={chosen} />;
      return (
        <span className="chips">
          {chosen.map((o) => <Chip key={o.id} option={o} />)}
        </span>
      );
    }
    case "person": {
      const byId = peopleIndex(people);
      return (
        <span className="chips">
          {(value as string[]).map((id) => {
            const p = byId.get(id);
            const away = p?.awayUntil ? awayLabel(p.awayUntil) : null;
            return (
              <span key={id} className={away ? "person is-away" : "person"} title={away ? `${p!.name}, ${away}` : undefined}>
                {p?.name ?? "Onbekend"}
              </span>
            );
          })}
        </span>
      );
    }
    case "date": {
      const d = oneDeadline(property, value as DateValue);
      if (fit && d.end) return <TimelineBar value={d} />;
      return <span className="date-value">{formatDate(d)}</span>;
    }
    case "checkbox":
      return <input type="checkbox" checked={value === true} disabled aria-label={property.name} />;
    case "url": {
      const href = String(value);
      const safe = /^https?:\/\//i.test(href) ? href : `https://${href}`;
      return (
        <a href={safe} target="_blank" rel="noopener noreferrer" className="url-value" onClick={(e) => e.stopPropagation()}>
          {href.replace(/^https?:\/\//i, "")}
        </a>
      );
    }
    case "number":
      return <span className="num">{formatNumber(property, value as number)}</span>;
    case "phone":
      return <a href={`tel:${String(value).replace(/[^\d+]/g, "")}`} className="url-value" onClick={(e) => e.stopPropagation()}><Phone className="inline-icon" aria-hidden />{String(value)}</a>;
    case "email":
      return <a href={`mailto:${String(value)}`} className="url-value" onClick={(e) => e.stopPropagation()}><Mail className="inline-icon" aria-hidden />{String(value)}</a>;
    case "place":
      return (
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(value))}`} target="_blank" rel="noopener noreferrer" className="url-value" onClick={(e) => e.stopPropagation()}>
          <MapPin className="inline-icon" aria-hidden />{String(value)}
        </a>
      );
    case "relation":
      return <RelationDisplay property={property} value={value as string[]} />;
    case "files":
      return <FileChips refs={value as string[]} />;
    case "id":
      return <span className="num muted">{formatId(property, value)}</span>;
    case "createdBy":
    case "lastEditedBy": {
      const byId = peopleIndex(people);
      return (
        <span className="chips">
          {(value as string[]).map((id) => <span key={id} className="person">{byId.get(id)?.name ?? "Onbekend"}</span>)}
        </span>
      );
    }
    case "createdTime":
    case "lastEditedTime":
    case "completedTime":
      return <span className="date-value muted">{formatDate(value as DateValue)}</span>;
    case "formula":
    case "rollup":
      return <ComputedValue property={property} value={value} />;
    default:
      return <span className="text-value">{String(value)}</span>;
  }
}

const formatNumber = formatNumberValue;

/** Uitkomst van een formule of samentelling: kan een getal, tekst, vinkje, datum of lijst zijn. */
function ComputedValue({ property, value }: { property: Property; value: PropValue }) {
  if (typeof value === "boolean") return <input type="checkbox" checked={value} disabled aria-label={property.name} />;
  if (typeof value === "number") return <span className="num">{formatNumber(property, Math.round(value * 1e6) / 1e6)}{property.type === "rollup" && property.rollup?.fn === "percentChecked" ? "%" : ""}</span>;
  if (Array.isArray(value)) return <span className="chips">{value.map((v, i) => <span key={i} className="chip c-gray">{String(v)}</span>)}</span>;
  if (value && typeof value === "object") return <span className="date-value">{formatDate(value as DateValue)}</span>;
  return <span className="text-value">{String(value)}</span>;
}

function RelationDisplay({ property, value }: { property: Property; value: string[] }) {
  const { related } = useDbExt();
  const rel = property.relation && related[property.relation.databaseId];
  const byId = rel ? rowIndex(rel.rows) : null;
  return (
    <span className="chips">
      {value.map((id) => {
        const found = byId?.get(id);
        // Een verwijderde (of voor jou verborgen) rij niet tonen; zonder toegang tot de database alleen "…".
        if (rel && !found) return null;
        const title = rel ? found!.title || "Naamloos" : "…";
        return (
          <a key={id} href={`/p/${id}`} className="relation-chip" onClick={(e) => e.stopPropagation()} title={rel ? undefined : "Geen toegang tot het gekoppelde bord"}>
            {title}
          </a>
        );
      })}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Bewerken
// ---------------------------------------------------------------------------------------------

export interface CellProps {
  property: Property;
  value: PropValue;
  people: People;
  editable: boolean;
  onChange: (value: PropValue) => void;
  /** Bij bestanden: de rij waar ze bij horen (bepaalt wie ze mag openen). */
  rowId?: string;
  /** Nieuwe keuze aanmaken bij keuze-, meerkeuze- en statusvelden. */
  onCreateOption?: (name: string) => Option | null;
  /** Bij een tekstveld: zoveel tekens passen erin. */
  maxLength?: number;
  /** Op één regel passen (bordcel): meerkeuze toont wat past en "+2" voor de rest, zoals in Monday. */
  fit?: boolean;
}

export function Cell(props: CellProps) {
  const { property, value, people, editable } = props;
  const { errors } = useDbExt();
  if (property.type === "formula" && errors[property.id]) {
    return <span className="cell-error" title={errors[property.id]}>Fout in formule</span>;
  }
  if (property.type === "timeTracking") return props.rowId ? <TimeCell rowId={props.rowId} editable={editable} /> : null;
  if (!editable || isComputed(property.type)) return <ValueDisplay property={property} value={value} people={people} fit={props.fit} />;
  switch (property.type) {
    case "text":
    case "url":
    case "number":
    case "phone":
    case "email":
    case "place":
      return <InlineInput {...props} />;
    case "relation":
      return <RelationCell {...props} />;
    case "files":
      return props.rowId ? <FilesCell {...props} rowId={props.rowId} /> : <ValueDisplay property={property} value={value} people={people} />;
    case "checkbox":
      return (
        <input
          type="checkbox"
          className="cell-checkbox"
          checked={value === true}
          aria-label={property.name}
          onChange={(e) => props.onChange(e.target.checked)}
        />
      );
    case "select":
    case "status":
    case "multiSelect":
      return <OptionsCell {...props} />;
    case "person":
      return <PersonCell {...props} />;
    case "date":
      return <DateCell {...props} />;
  }
}

function InlineInput({ property, value, onChange, people, maxLength }: CellProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  const commit = () => {
    setEditing(false);
    if (property.type === "number") {
      const n = draft.trim() === "" ? null : Number(draft.replace(",", "."));
      if (n === null || Number.isFinite(n)) onChange(n);
    } else onChange(draft);
  };

  if (!editing) {
    return (
      <button
        type="button"
        className="cell-button"
        aria-label={`${property.name} bewerken`}
        onClick={() => {
          setDraft(value === null || value === undefined ? "" : String(value));
          setEditing(true);
        }}
      >
        <ValueDisplay property={property} value={value} people={people} />
        {(value === null || value === "") && <span className="cell-empty">{t("veld.leeg")}</span>}
      </button>
    );
  }
  return (
    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
      ref={input}
      className="cell-input"
      type={property.type === "url" ? "url" : property.type === "email" ? "email" : property.type === "phone" ? "tel" : "text"}
      inputMode={property.type === "number" ? "decimal" : property.type === "phone" ? "tel" : undefined}
      value={draft}
      maxLength={maxLength}
      aria-label={property.name}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setEditing(false);
      }}
    />
  );
}

function OptionsCell({ property, value, onChange, onCreateOption, people, fit }: CellProps) {
  const multi = property.type === "multiSelect";
  const selected = multi ? ((value as string[] | null) ?? []) : value ? [value as string] : [];
  const [query, setQuery] = useState("");
  const options = property.options ?? [];
  const filtered = query ? options.filter((o) => o.name.toLowerCase().includes(query.toLowerCase())) : options;
  const exact = !!query && options.some((o) => o.name.toLowerCase() === query.trim().toLowerCase());
  // Pijltjes en Enter in de zoeklijst, zoals in RelationPicker (BO-6).
  const keuze = useLijstKeuze(filtered.length, (i) => `opt-${property.id}-${filtered[i]?.id}`);

  const toggle = (id: string, close: () => void) => {
    if (multi) onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
    else {
      onChange(selected[0] === id ? null : id);
      close();
    }
  };

  return (
    <Popover
      label={t("veld.kiezen", { naam: property.name })}
      triggerClassName="cell-button"
      trigger={
        <>
          <ValueDisplay property={property} value={value} people={people} fit={fit} />
          {!selected.length && <span className="cell-empty">{t("veld.leeg")}</span>}
        </>
      }
      onClose={() => (setQuery(""), keuze.reset(true))}
    >
      {(close) => (
        <div className="opt-panel" onKeyDownCapture={(e) => {
          // Op een keuze: een letter gaat naar het zoekveld.
          if (e.target instanceof HTMLButtonElement && isTypteken(e)) e.currentTarget.querySelector("input")?.focus();
        }}>
          {(
            // Zonder nieuwe keuzes staat het zoekveld er bij veel keuzes, en anders zodra je begint te typen.
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
              className={onCreateOption || options.length > VEEL_KEUZES || query ? "pop-input" : "sr-only"}
              placeholder={onCreateOption ? "Zoek of maak een keuze…" : t("veld.zoek")}
              value={query}
              autoFocus={Boolean(onCreateOption)}
              aria-label={onCreateOption ? "Zoek of maak een keuze" : t("veld.zoek")}
              role="combobox"
              aria-expanded
              aria-controls={`opt-list-${property.id}`}
              {...keuze.veld}
              onChange={(e) => (setQuery(e.target.value), keuze.reset())}
              onKeyDown={(e) => {
                // Met een pijltje gekozen: Enter kiest die regel.
                if (keuze.veld["aria-activedescendant"] && keuze.onKeyDown(e, (i) => filtered[i] && toggle(filtered[i]!.id, close))) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") return void keuze.onKeyDown(e, () => {});
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (filtered[0] && (exact || (onCreateOption ? !query.trim() : query.trim()))) toggle((filtered.find((o) => o.name.toLowerCase() === query.trim().toLowerCase()) ?? filtered[0]).id, close);
                else if (query.trim() && onCreateOption) {
                  const o = onCreateOption(query);
                  if (o) toggle(o.id, close);
                  setQuery("");
                }
              }}
            />
          )}
          <ul className="opt-list" role="listbox" id={`opt-list-${property.id}`} aria-multiselectable={multi}>
            {filtered.map((o, i) => (
              <li key={o.id}>
                <button type="button" role="option" id={`opt-${property.id}-${o.id}`} aria-selected={selected.includes(o.id)} className={keuze.gemarkeerd(i) ? "active" : undefined} onMouseEnter={() => keuze.hover(i)} onClick={() => toggle(o.id, close)}>
                  <span className="check">{selected.includes(o.id) ? <Check aria-hidden /> : null}</span>
                  <Chip option={o} />
                </button>
              </li>
            ))}
          </ul>
          {query.trim() && !exact && onCreateOption && (
            <button
              type="button"
              className="opt-create"
              onClick={() => {
                const o = onCreateOption(query);
                if (o) toggle(o.id, close);
                setQuery("");
              }}
            >
              + Maak &quot;{query.trim()}&quot;
            </button>
          )}
          {query.trim() && options.length > 0 && !filtered.length && !onCreateOption && <p className="muted pop-note">{t("veld.nietsGevonden")}</p>}
          {!options.length && !onCreateOption && <p className="muted pop-note">Nog geen keuzes.</p>}
        </div>
      )}
    </Popover>
  );
}

/** Rijen uit de gekoppelde database kiezen, met zoeken. */
/**
 * Bord koppelen (2.3): een keuzelijst zoals in Monday. Wat gekoppeld is staat bovenaan (klik om los te maken),
 * daaronder de items per groep van het andere bord met hun status. Pijltjes en Enter werken; staat het item er nog
 * niet, dan maak je het meteen aan in het andere bord (als je daar mag bewerken).
 */
function RelationCell(props: CellProps) {
  const { property, value, people, fit } = props;
  return (
    <Popover
      label={`${property.name} koppelen`}
      triggerClassName="cell-button"
      width={340}
      trigger={
        <>
          <ValueDisplay property={property} value={value} people={people} fit={fit} />
          {!(value as string[] | null)?.length && <span className="cell-empty">{t("veld.leeg")}</span>}
        </>
      }
    >
      <RelationPicker {...props} />
    </Popover>
  );
}

// Alleen een geopende cel heeft de (mogelijk duizenden) keuzes uit het andere bord nodig.
function RelationPicker({ property, value, onChange }: CellProps) {
  const { related, reload } = useDbExt();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const rel = property.relation && related[property.relation.databaseId];
  const selected = useMemo(() => (value as string[] | null) ?? [], [value]);
  const list = useMemo(() => (rel ? relationChoices(rel, q, selected) : null), [rel, q, selected]);
  const flat: RelationChoice[] = list ? [...list.selected, ...list.groups.flatMap((g) => g.items)] : [];
  const exact = flat.some((c) => c.title.toLowerCase() === q.trim().toLowerCase());
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  const create = async () => {
    const title = q.trim();
    if (!title || !rel || busy) return;
    setBusy(true);
    try {
      const row = await addDatabaseRow(rel.id, { title });
      onChange([...selected, row.id]);
      setQ("");
      reload?.();
    } catch {
      showToast(t("koppelen.nieuwMislukt"), { error: true });
    } finally {
      setBusy(false);
    }
  };
  const option = (c: RelationChoice, i: number) => (
    <li key={c.id}>
      <button
        type="button"
        role="option"
        id={`rel-${property.id}-${c.id}`}
        aria-selected={selected.includes(c.id)}
        className={i === active ? "active" : undefined}
        onMouseEnter={() => setActive(i)}
        onClick={() => toggle(c.id)}
      >
        <span className="check">{selected.includes(c.id) ? <Check aria-hidden /> : null}</span>
        <span className="rel-title">{c.title}</span>
        {c.status && <span className={`chip c-${c.status.color} rel-status`}>{c.status.name}</span>}
      </button>
    </li>
  );
  let i = 0;
  return (
    <>
      {!rel || !list ? (
        <p className="muted pop-note">Je hebt geen toegang tot het gekoppelde bord.</p>
      ) : (
        <div className="rel-picker">
          <div className="pop-search">
            <Search aria-hidden />
            <input
              autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
              className="pop-input"
              placeholder={t("koppelen.zoek", { bord: rel.title || "het andere bord" })}
              value={q}
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls={`rel-list-${property.id}`}
              aria-activedescendant={flat[active] ? `rel-${property.id}-${flat[active]!.id}` : undefined}
              onChange={(e) => (setQ(e.target.value), setActive(0))}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (flat.length) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : flat.length - 1)) % flat.length);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  // Enter kiest wat gemarkeerd is; staat er niets, dan wordt het een nieuw item.
                  if (flat[active]) toggle(flat[active]!.id);
                  else if (q.trim() && rel.canCreate) void create();
                }
              }}
            />
          </div>
          <ul className="opt-list rel-list" role="listbox" id={`rel-list-${property.id}`} aria-multiselectable>
            {list.selected.length > 0 && (
              <>
                <li className="rel-group" role="presentation">{t("koppelen.gekoppeld")}</li>
                {list.selected.map((c) => option(c, i++))}
              </>
            )}
            {list.groups.map((g) => (
              <Fragment key={g.id || "-"}>
                {g.name && (
                  <li className="rel-group" role="presentation">
                    {g.color && <span className={`rel-dot c-${g.color}`} aria-hidden />}
                    {g.name}
                  </li>
                )}
                {g.items.map((c) => option(c, i++))}
              </Fragment>
            ))}
            {!flat.length && <li className="muted pop-note">Niets gevonden.</li>}
            {list.more && <li className="muted pop-note">{t("koppelen.meer")}</li>}
          </ul>
          {q.trim() && !exact && rel.canCreate && (
            <button type="button" className="opt-create" disabled={busy} onClick={() => void create()}>
              <Plus aria-hidden /> {t("koppelen.nieuw", { naam: q.trim(), bord: rel.title || "het andere bord" })}
            </button>
          )}
        </div>
      )}
    </>
  );
}

function PersonCell({ property, value, onChange, people }: CellProps) {
  const selected = (value as string[] | null) ?? [];
  return (
    <Popover
      label={t("veld.kiezen", { naam: property.name })}
      triggerClassName="cell-button"
      trigger={
        <>
          <ValueDisplay property={property} value={value} people={people} />
          {!selected.length && <span className="cell-empty">{t("veld.leeg")}</span>}
        </>
      }
    >
      {() => (
        <ul className="opt-list" role="listbox" aria-multiselectable>
          {people.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                role="option"
                aria-selected={selected.includes(p.id)}
                onClick={() => onChange(selected.includes(p.id) ? selected.filter((s) => s !== p.id) : [...selected, p.id])}
              >
                <span className="check">{selected.includes(p.id) ? <Check aria-hidden /> : null}</span>
                <span className="person">{p.name}</span>
                {p.awayUntil && <span className="person-away">{awayLabel(p.awayUntil)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}

function DateCell({ property, value, onChange, people, fit }: CellProps) {
  // Een deadline is één dag (#52): daar kun je geen einddatum bij zetten.
  const oneDay = isDeadlineColumn(property);
  const v = value ? oneDeadline(property, value as DateValue) : null;
  const [withTime, setWithTime] = useState(v?.start.length === 16);
  const [endOn, setWithEnd] = useState(Boolean(v?.end));
  const withEnd = endOn && !oneDay;
  const dayPart = (s?: string | null) => (s ? s.slice(0, 10) : "");
  const timePart = (s?: string | null) => (s && s.length === 16 ? s.slice(11) : "09:00");

  const set = (start: string, end: string | null, time: boolean) => {
    if (!start) return onChange(null);
    const fmt = (d: string, t: string) => (time ? `${d}T${t}` : d);
    onChange({
      start: fmt(start, timePart(v?.start)),
      ...(end ? { end: fmt(end, timePart(v?.end)) } : {}),
    });
  };

  return (
    <Popover
      label={t("veld.kiezen", { naam: property.name })}
      triggerClassName="cell-button"
      width={312}
      trigger={
        <>
          <ValueDisplay property={property} value={value} people={people} fit={fit} />
          {!v && <span className="cell-empty">{t("veld.leeg")}</span>}
        </>
      }
    >
      {(close) => (
        <div
          className="date-panel"
          // Met het toetsenbord (BO-6): ↓ in het datumveld opent de kalender, Enter op een dag of in een veld zet de
          // datum en sluit het venster; de focus gaat terug naar de cel. Met de muis blijft alles zoals het was.
          onKeyDownCapture={(e) => {
            const el = e.target as HTMLElement;
            if (e.key === "Enter" && el.closest("[data-day]")) requestAnimationFrame(close);
          }}
          onKeyDown={(e) => {
            const el = e.target as HTMLElement;
            if (!(el instanceof HTMLInputElement) || el.type !== "text") return;
            if (e.key === "Enter") close();
            else if (e.key === "ArrowDown" && !e.altKey) {
              const knop = el.parentElement?.querySelector<HTMLButtonElement>(".date-input-btn");
              if (knop && knop.getAttribute("aria-expanded") !== "true" && !knop.disabled) {
                e.preventDefault();
                knop.click();
              }
            }
          }}
        >
          <div className={"date-fields" + (withTime ? " with-time" : "")}>
            <label className="date-field">
              <span>{withEnd ? t("datum.van") : t("datum.datum")}</span>
              <DateInput
                value={dayPart(v?.start)}
                onChange={(d) => {
                  const end = dayPart(v?.end);
                  set(d, withEnd ? (end && end >= d ? end : d) : null, withTime);
                }}
              />
            </label>
            {withTime && (
              <label className="date-field">
                <span>{t("datum.tijd")}</span>
                <TimeInput
                  value={timePart(v?.start)}
                  required
                  disabled={!v}
                  onChange={(tm) => v && onChange({ ...v, start: `${dayPart(v.start)}T${tm}` })}
                />
              </label>
            )}
            {withEnd && (
              <label className="date-field">
                <span>{t("datum.totEnMet")}</span>
                <DateInput
                  value={dayPart(v?.end)}
                  min={dayPart(v?.start)}
                  disabled={!v}
                  onChange={(d) => v && set(dayPart(v.start), d || null, withTime)}
                />
              </label>
            )}
            {withEnd && withTime && (
              <label className="date-field">
                <span>{t("datum.tijd")}</span>
                <TimeInput
                  value={timePart(v?.end)}
                  required
                  disabled={!v?.end}
                  onChange={(tm) => v?.end && onChange({ ...v, end: `${dayPart(v.end)}T${tm}` })}
                />
              </label>
            )}
          </div>
          <div className="date-toggles">
            {!oneDay && (
              <label className="date-toggle">
                <input
                  type="checkbox"
                  checked={withEnd}
                  onChange={(e) => {
                    setWithEnd(e.target.checked);
                    if (v) set(dayPart(v.start), e.target.checked ? dayPart(v.start) : null, withTime);
                  }}
                />
                <span>{t("datum.einddatum")}</span>
              </label>
            )}
            <label className="date-toggle">
              <input
                type="checkbox"
                checked={withTime}
                onChange={(e) => {
                  setWithTime(e.target.checked);
                  if (v) set(dayPart(v.start), withEnd ? dayPart(v.end) : null, e.target.checked);
                }}
              />
              <span>{t("datum.metTijd")}</span>
            </label>
          </div>
          <div className="date-actions">
            <span className="date-snel">
              {snelDagen().map(({ key, day }) => (
                <button key={key} type="button" className="btn ghost small" title={key === "volgendeWeek" ? t("datum.volgendeWeekUitleg", { dag: kort(day, false) }) : undefined} onClick={() => {
                  const end = dayPart(v?.end);
                  set(day, withEnd ? (end > day ? end : day) : null, withTime);
                }}>
                  {t(`datum.${key}`)}
                </button>
              ))}
            </span>
            {v && (
              <button type="button" className="btn ghost small danger" onClick={() => onChange(null)}>
                {t("datum.wissen")}
              </button>
            )}
          </div>
        </div>
      )}
    </Popover>
  );
}

/** Bestanden als klikbare chips; openen gaat via /api/files, met de rechten van de rij. */
function FileChips({ refs, onRemove }: { refs: string[]; onRemove?: (ref: string) => void }) {
  return (
    <span className="chips files-chips">
      {refs.map((ref) => {
        const f = describeFileValue(ref);
        const Icon = f.kind === "upload" ? Paperclip : f.kind === "box" || f.kind === "sharepoint" ? FolderOpen : Link2;
        return (
          <span key={ref} className={`file-chip file-${f.kind}`}>
            <a href={f.href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={f.kind === "upload" ? f.name : f.href}>
              <Icon className="inline-icon" aria-hidden />
              {f.name}
            </a>
            {onRemove && (
              <button type="button" className="file-remove" aria-label={`${f.name} weghalen`} onClick={(e) => (e.stopPropagation(), onRemove(ref))}>
                ×
              </button>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** Bestanden toevoegen (uploaden naar de rij) en weghalen. */
function FilesCell({ value, onChange, rowId, property }: CellProps & { rowId: string }) {
  const refs = (value as string[] | null) ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState(false);
  const [link, setLink] = useState("");
  const addLink = () => {
    const url = link.trim();
    if (!url) return setLinking(false);
    if (!isFileLink(url)) return setError(t("bestanden.linkFout"));
    setError(null);
    setLink("");
    setLinking(false);
    if (!refs.includes(url)) onChange([...refs, url]);
  };
  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    setError(null);
    const added: string[] = [];
    for (const file of Array.from(list)) {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("pageId", rowId);
      const res = await fetch("/api/files", { method: "POST", body: fd }).catch(() => null);
      const json = res ? ((await res.json().catch(() => ({}))) as { id?: string; error?: string }) : { error: "Uploaden is niet gelukt." };
      if (!res?.ok || !json.id) {
        setError(json.error ?? "Uploaden is niet gelukt.");
        continue;
      }
      added.push(`${json.id}/${file.name.replace(/[/\n]/g, "_").slice(0, 255) || "bestand"}`);
    }
    setBusy(false);
    if (added.length) onChange([...refs, ...added]);
    if (input.current) input.current.value = "";
  };
  return (
    <span className="files-cell" onClick={(e) => e.stopPropagation()}>
      <FileChips refs={refs} onRemove={(ref) => onChange(refs.filter((r) => r !== ref))} />
      <button type="button" className="icon-btn files-add" aria-label={`Bestand uploaden naar ${property.name}`} title={t("bestanden.uploaden")} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "…" : <Plus aria-hidden />}
      </button>
      <button type="button" className="icon-btn files-add" aria-label={`Link toevoegen aan ${property.name}`} title={`${t("bestanden.linkToevoegen")}. ${t("bestanden.uitleg")}`} onClick={() => setLinking((v) => !v)}>
        <Link2 aria-hidden />
      </button>
      {linking && (
        <input
          className="files-link-input"
          type="url"
          autoFocus
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          placeholder={t("bestanden.linkPlaats")}
          aria-label={t("bestanden.linkPlaats")}
          value={link}
          onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addLink();
            }
            if (e.key === "Escape") {
              setLink("");
              setLinking(false);
            }
          }}
          onBlur={addLink}
        />
      )}
      <input ref={input} type="file" multiple hidden onChange={(e) => void upload(e.target.files)} />
      {error && <span className="cell-error" role="alert">{error}</span>}
    </span>
  );
}

/** Tijdregistratie: totaal van iedereen, en een knop om je eigen timer te starten of te stoppen. */
function TimeCell({ rowId, editable }: { rowId: string; editable: boolean }) {
  const { time, reload } = useDbExt();
  const t = time?.[rowId];
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  // De lopende teller pas in de browser tonen (op de server is "nu" een ander moment).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Direct na een klik: eigen stand tot de server bijgewerkt is. `base` = alles behalve jouw lopende timer.
  const [local, setLocal] = useState<{ mine: string | null; base: number } | null>(null);
  const mine = local ? local.mine : (t?.mine ?? null);
  const base = local ? local.base : (t?.seconds ?? 0);
  const running = Boolean(mine) || (t?.others ?? 0) > 0;
  useEffect(() => {
    if (!running) return;
    return watchClock(() => tick((n) => n + 1));
  }, [running]);
  useEffect(() => setLocal(null), [t?.seconds, t?.mine]);
  const seconds = base + (mine ? (Date.now() - Date.parse(mine)) / 1000 : 0);
  return (
    <span className={"time-cell" + (mine ? " running" : "")} onClick={(e) => e.stopPropagation()}>
      {editable && (
        <button
          type="button"
          className="icon-btn time-toggle"
          disabled={busy}
          aria-label={mine ? "Timer stoppen" : "Timer starten"}
          title={mine ? "Timer stoppen" : "Timer starten (een andere timer van jou stopt dan)"}
          onClick={async () => {
            setBusy(true);
            if (mine) {
              setLocal({ mine: null, base: seconds });
              await stopTimerAction(rowId);
            } else {
              setLocal({ mine: new Date().toISOString(), base });
              await startTimerAction(rowId);
            }
            setBusy(false);
            reload?.();
            window.dispatchEvent(new Event("homebase:timer"));
          }}
        >
          {mine ? <Square aria-hidden /> : <Play aria-hidden />}
        </button>
      )}
      <span className="num">{!mounted && mine ? "" : seconds > 0 ? formatDuration(seconds, Boolean(mine)) : editable ? "" : "—"}</span>
      {(t?.others ?? 0) > 0 && <span className="time-others" title={`${t!.others} ${t!.others === 1 ? "collega houdt" : "collega's houden"} nu tijd bij`}>●</span>}
    </span>
  );
}
