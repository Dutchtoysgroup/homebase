"use client";

import { awayLabel } from "@/lib/away-model";
import { useEffect, useRef, useState } from "react";
import { Check, FolderOpen, Link2, Mail, MapPin, Paperclip, Phone, Play, Plus, Search, Square } from "lucide-react";
import { t } from "@/lib/teksten";
import { startTimerAction, stopTimerAction } from "@/app/actions";
import { formatDuration } from "@/lib/time-format";
import {
  COLOR_LABELS,
  isComputed,
  describeFileValue,
  isFileLink,
  type DateValue,
  type Option,
  type PropValue,
  type Property,
} from "@/lib/db-model";
import { formatId } from "@/lib/db-compute";
import { Popover } from "./Popover";
import { useDbExt } from "./context";

export type People = { id: string; name: string; awayUntil?: string | null }[];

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

const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

export function formatDay(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  const sameYear = y === new Date().getFullYear();
  const time = value.length === 16 ? ` ${value.slice(11)}` : "";
  return `${d} ${MONTHS[m - 1]}${sameYear ? "" : ` ${y}`}${time}`;
}

export function formatDate(v: DateValue | null): string {
  if (!v) return "";
  return v.end ? `${formatDay(v.start)} → ${formatDay(v.end)}` : formatDay(v.start);
}

/** Alleen tonen (bord, kalender, of zonder bewerkrechten). */
export function ValueDisplay({ property, value, people }: { property: Property; value: PropValue; people: People }) {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) {
    return property.type === "checkbox" ? <input type="checkbox" checked={false} disabled aria-label={property.name} /> : null;
  }
  switch (property.type) {
    case "select":
    case "status": {
      const o = property.options?.find((x) => x.id === value);
      return o ? <Chip option={o} /> : null;
    }
    case "multiSelect":
      return (
        <span className="chips">
          {(value as string[]).map((id) => {
            const o = property.options?.find((x) => x.id === id);
            return o ? <Chip key={id} option={o} /> : null;
          })}
        </span>
      );
    case "person":
      return (
        <span className="chips">
          {(value as string[]).map((id) => {
            const p = people.find((x) => x.id === id);
            const away = p?.awayUntil ? awayLabel(p.awayUntil) : null;
            return (
              <span key={id} className={away ? "person is-away" : "person"} title={away ? `${p!.name}, ${away}` : undefined}>
                {p?.name ?? "Onbekend"}
              </span>
            );
          })}
        </span>
      );
    case "date":
      return <span className="date-value">{formatDate(value as DateValue)}</span>;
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
    case "lastEditedBy":
      return (
        <span className="chips">
          {(value as string[]).map((id) => <span key={id} className="person">{people.find((p) => p.id === id)?.name ?? "Onbekend"}</span>)}
        </span>
      );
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

function formatNumber(property: Property, n: number) {
  if (property.numberFormat === "euro") return n.toLocaleString("nl-NL", { style: "currency", currency: "EUR" });
  if (property.numberFormat === "percent") return `${n.toLocaleString("nl-NL")}%`;
  return n.toLocaleString("nl-NL");
}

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
  return (
    <span className="chips">
      {value.map((id) => {
        const found = rel?.rows.find((r) => r.id === id);
        // Een verwijderde (of voor jou verborgen) rij niet tonen; zonder toegang tot de database alleen "…".
        if (rel && !found) return null;
        const title = rel ? found!.title || "Naamloos" : "…";
        return (
          <a key={id} href={`/p/${id}`} className="relation-chip" onClick={(e) => e.stopPropagation()} title={rel ? undefined : "Geen toegang tot de gekoppelde database"}>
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
}

export function Cell(props: CellProps) {
  const { property, value, people, editable } = props;
  const { errors } = useDbExt();
  if (property.type === "formula" && errors[property.id]) {
    return <span className="cell-error" title={errors[property.id]}>Fout in formule</span>;
  }
  if (property.type === "timeTracking") return props.rowId ? <TimeCell rowId={props.rowId} editable={editable} /> : null;
  if (!editable || isComputed(property.type)) return <ValueDisplay property={property} value={value} people={people} />;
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

function InlineInput({ property, value, onChange, people }: CellProps) {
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
        {(value === null || value === "") && <span className="cell-empty">Leeg</span>}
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

function OptionsCell({ property, value, onChange, onCreateOption, people }: CellProps) {
  const multi = property.type === "multiSelect";
  const selected = multi ? ((value as string[] | null) ?? []) : value ? [value as string] : [];
  const [query, setQuery] = useState("");
  const options = property.options ?? [];
  const filtered = options.filter((o) => o.name.toLowerCase().includes(query.toLowerCase()));
  const exact = options.some((o) => o.name.toLowerCase() === query.trim().toLowerCase());

  const toggle = (id: string, close: () => void) => {
    if (multi) onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
    else {
      onChange(selected[0] === id ? null : id);
      close();
    }
  };

  return (
    <Popover
      label={`${property.name} kiezen`}
      triggerClassName="cell-button"
      trigger={
        <>
          <ValueDisplay property={property} value={value} people={people} />
          {!selected.length && <span className="cell-empty">Leeg</span>}
        </>
      }
      onClose={() => setQuery("")}
    >
      {(close) => (
        <div className="opt-panel">
          {onCreateOption && (
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
              className="pop-input"
              placeholder="Zoek of maak een keuze…"
              value={query}
              autoFocus
              aria-label="Zoek of maak een keuze"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (filtered[0] && (exact || !query.trim())) toggle(filtered[0].id, close);
                else if (query.trim() && onCreateOption) {
                  const o = onCreateOption(query);
                  if (o) toggle(o.id, close);
                  setQuery("");
                }
              }}
            />
          )}
          <ul className="opt-list" role="listbox" aria-multiselectable={multi}>
            {filtered.map((o) => (
              <li key={o.id}>
                <button type="button" role="option" aria-selected={selected.includes(o.id)} onClick={() => toggle(o.id, close)}>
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
          {!options.length && !onCreateOption && <p className="muted pop-note">Nog geen keuzes.</p>}
        </div>
      )}
    </Popover>
  );
}

/** Rijen uit de gekoppelde database kiezen, met zoeken. */
function RelationCell({ property, value, onChange, people }: CellProps) {
  const { related } = useDbExt();
  const [q, setQ] = useState("");
  const rel = property.relation && related[property.relation.databaseId];
  const selected = (value as string[] | null) ?? [];
  const rows = (rel?.rows ?? []).filter((r) => !q || (r.title || "Naamloos").toLowerCase().includes(q.toLowerCase())).slice(0, 50);
  return (
    <Popover
      label={`${property.name} koppelen`}
      triggerClassName="cell-button"
      trigger={
        <>
          <ValueDisplay property={property} value={value} people={people} />
          {!selected.length && <span className="cell-empty">Leeg</span>}
        </>
      }
      onClose={() => setQ("")}
    >
      {!rel ? (
        <p className="muted pop-note">Je hebt geen toegang tot de gekoppelde database.</p>
      ) : (
        <>
          <div className="pop-search"><Search aria-hidden /><input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" placeholder={`Zoek in ${rel.title || "de database"}…`} value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
          <ul className="opt-list" role="listbox" aria-multiselectable>
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected.includes(r.id)}
                  onClick={() => onChange(selected.includes(r.id) ? selected.filter((s) => s !== r.id) : [...selected, r.id])}
                >
                  <span className="check">{selected.includes(r.id) ? <Check aria-hidden /> : null}</span>
                  <span>{r.title || "Naamloos"}</span>
                </button>
              </li>
            ))}
            {!rows.length && <li className="muted pop-note">Niets gevonden.</li>}
          </ul>
        </>
      )}
    </Popover>
  );
}

function PersonCell({ property, value, onChange, people }: CellProps) {
  const selected = (value as string[] | null) ?? [];
  return (
    <Popover
      label={`${property.name} kiezen`}
      triggerClassName="cell-button"
      trigger={
        <>
          <ValueDisplay property={property} value={value} people={people} />
          {!selected.length && <span className="cell-empty">Leeg</span>}
        </>
      }
    >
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
    </Popover>
  );
}

function DateCell({ property, value, onChange, people }: CellProps) {
  const v = value as DateValue | null;
  const [withTime, setWithTime] = useState(v?.start.length === 16);
  const [withEnd, setWithEnd] = useState(Boolean(v?.end));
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
      label={`${property.name} kiezen`}
      triggerClassName="cell-button"
      width={260}
      trigger={
        <>
          <ValueDisplay property={property} value={value} people={people} />
          {!v && <span className="cell-empty">Leeg</span>}
        </>
      }
    >
      <div className="date-panel">
        <label>
          Datum
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            type="date"
            value={dayPart(v?.start)}
            onChange={(e) => set(e.target.value, withEnd ? dayPart(v?.end) || e.target.value : null, withTime)}
          />
        </label>
        {withTime && (
          <label>
            Tijd
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
              type="time"
              value={timePart(v?.start)}
              onChange={(e) => v && onChange({ ...v, start: `${dayPart(v.start)}T${e.target.value}` })}
            />
          </label>
        )}
        {withEnd && (
          <label>
            Tot en met
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
              type="date"
              value={dayPart(v?.end)}
              min={dayPart(v?.start)}
              onChange={(e) => v && set(dayPart(v.start), e.target.value, withTime)}
            />
          </label>
        )}
        <label className="row-check">
          <input
            type="checkbox"
            checked={withTime}
            onChange={(e) => {
              setWithTime(e.target.checked);
              if (v) set(dayPart(v.start), withEnd ? dayPart(v.end) : null, e.target.checked);
            }}
          />
          Met tijd
        </label>
        <label className="row-check">
          <input
            type="checkbox"
            checked={withEnd}
            onChange={(e) => {
              setWithEnd(e.target.checked);
              if (v) set(dayPart(v.start), e.target.checked ? dayPart(v.start) : null, withTime);
            }}
          />
          Einddatum
        </label>
        <div className="row">
          <button type="button" className="btn ghost" onClick={() => set(new Date().toLocaleDateString("sv-SE"), null, withTime)}>
            Vandaag
          </button>
          {v && (
            <button type="button" className="btn ghost" onClick={() => onChange(null)}>
              Wissen
            </button>
          )}
        </div>
      </div>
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
    const i = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(i);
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
