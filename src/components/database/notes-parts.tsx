"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/lib/teksten";
import { showToast } from "@/components/Toast";
import { ArrowDown, ArrowUp, Bell, BellOff, Check, ChevronLeft, ChevronRight, Flag, FolderPlus, ListChecks, NotebookText, Plus, Repeat as RepeatIcon, Share2, SquareCheckBig, Tag, Trash2 } from "lucide-react";
import { addDays, COLORS, COLOR_LABELS, type Color, type Option } from "@/lib/db-model";
import { dayLabel, dueDay, dueState, formatRepeat, PRIORITIES, reminderAt, reminderPresets, repeatLabel, repeatPresets, sameRepeat, type ItemKind, type NoteItem, type Priority, type Repeat, type RepeatFreq } from "@/lib/notes-model";
import { DateTimeInput } from "@/components/DateInput";
import { formatDay, vandaag } from "@/lib/datum";
import type { Opties, Regel } from "@/lib/invoer-model";
import { Invoerregel, type Terug } from "@/components/Invoerregel";

/** Rond afvinkrondje zoals in TickTick. */
export function CheckButton({ done, disabled, onToggle, label, priority = 0, pop = false, className }: { done: boolean; disabled?: boolean; onToggle: () => void; label: string; priority?: Priority; pop?: boolean; className?: string }) {
  return (
    <span
      role="checkbox"
      tabIndex={disabled ? -1 : 0}
      aria-checked={done}
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={"tt-check" + (done ? " on" : "") + (priority ? ` p-${priority}` : "") + (pop ? " pop" : "") + (className ? ` ${className}` : "")}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onToggle();
      }}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !disabled) {
          e.preventDefault();
          e.stopPropagation();
          onToggle();
        }
      }}
    >
      {done && <Check aria-hidden />}
    </span>
  );
}

/** Deadline als korte tekst met kleur (rood als hij verlopen is), in de vaste notatie `formatDay` (F1). */
export function DueLabel({ due, today, done, className }: { due: string | null; today: string; done?: boolean; className?: string }) {
  const day = dueDay(due);
  if (!day || !due) return null;
  const state = done ? null : dueState(due, today);
  const time = due.length === 16 ? due.slice(11) : null;
  return (
    <span className={"tt-due" + (state ? ` ${state}` : "") + (className ? ` ${className}` : "")}>
      {formatDay(day, { today, time })}
      {state === "overdue" && <span className="sr-only"> ({t("datum.teLaat")})</span>}
    </span>
  );
}

type Bewaar = (regel: Regel, mayOpen: () => boolean) => Promise<boolean>;

/** De wachtrij van snel toevoegen: op volgorde bewaren, en bij een fout je tekst terug met Opnieuw. */
export function useSnelBewaren(onSubmit: Bewaar) {
  // Bij snel invoeren staat de volgende titel al klaar voordat de server de vorige heeft
  // bevestigd. Verwerk ze op volgorde en gebruik de gekozen lijst op het moment van Enter.
  const queue = useRef(Promise.resolve());
  // Zodra iemand verder typt, mag de vorige notitie de cursor niet meer overnemen.
  // De invoer kan alweer leeg zijn na een tweede Enter, dus kijk niet alleen naar de waarde.
  const revision = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const bewaar = (regel: Regel, terug: Terug, send: Bewaar = onSubmit) => {
    const input = box.current?.querySelector("input");
    const submitted = ++revision.current;
    const mayOpen = () => Boolean(input?.isConnected) && revision.current === submitted
      && (document.activeElement === input || document.activeElement === document.body);
    queue.current = queue.current.then(async () => {
      if (await send(regel, mayOpen).catch(() => false)) return;
      terug.herstel();
      // Typte je al door, dan blijft dat staan; de tekst die niet lukte, bewaar je met Opnieuw.
      showToast(t("notities.opslaanFout", { titel: terug.tekst }), {
        error: true,
        actions: [{ label: t("invoer.opnieuw"), run: () => { terug.haalWeg(); bewaar(regel, terug, send); } }],
      });
    });
  };
  return { box, bewaar, typte: () => { revision.current++; } };
}

/** De snelle invoer heeft geen invloed op de lijst tot je op Enter drukt. Bij een lijstwissel
 * blijft het veld gemonteerd, zodat een half getypte titel niet verdwijnt. Wat herkend is staat als chips onder het
 * veld (F5); `opties` zegt wat deze lijst leest. */
export function QuickAdd({ onSubmit, placeholder, inputRef, hidden, shortcut, opties }: {
  onSubmit: Bewaar;
  placeholder: string;
  inputRef?: React.Ref<HTMLInputElement>;
  hidden?: boolean;
  shortcut?: boolean;
  opties?: Opties;
}) {
  const { box, bewaar, typte } = useSnelBewaren(onSubmit);
  return (
    <div className="tt-add" hidden={hidden} ref={box} onInput={typte}>
      <Plus aria-hidden className="tt-add-icon" />
      <Invoerregel
        plek={{ vandaag: vandaag() }}
        opties={opties}
        inputRef={inputRef}
        className="tt-input"
        disabled={hidden}
        placeholder={placeholder}
        enterKeyHint="done"
        onPointerDown={typte}
        onSubmit={(regel, terug) => !hidden && bewaar(regel, terug)}
        aria-keyshortcuts={shortcut ? "T" : undefined}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
        aria-label={t("notities.invoer", { actie: placeholder })}
      />
      {shortcut && <kbd aria-hidden>T</kbd>}
    </div>
  );
}

/** Lijst aanpassen: naam, type, kleur, map, verwijderen. */
export function ListMenu({
  option,
  folders,
  onChange,
  onNewFolder,
  onDelete,
  onMove,
  zonderSoort = false,
  onDelen,
  gedeeldMet,
}: {
  option: Option;
  folders: { id: string; name: string }[];
  onChange: (patch: Partial<Option>) => void;
  onNewFolder: (name: string) => string | null;
  onDelete: () => void;
  /** Een plek omhoog of omlaag in de zijbalk (1.51); slepen kan ook. */
  onMove?: (dir: -1 | 1) => void;
  /** Alleen notities (Labs): geen keuze tussen notities en taken. */
  zonderSoort?: boolean;
  /** Labs lijsten-delen: opent het deelvenster van deze lijst. */
  onDelen?: () => void;
  /** Met wie de lijst gedeeld is (namen), als dat zo is. */
  gedeeldMet?: string;
}) {
  const [name, setName] = useState(option.name);
  const [folderName, setFolderName] = useState<string | null>(null);
  const kind: ItemKind = option.kind ?? "note";
  return (
    <div className="tt-list-edit">
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
        value={name}
        aria-label="Naam van de lijst"
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() && name.trim() !== option.name && onChange({ name: name.trim().slice(0, 100) })}
        onKeyDown={(e) => e.key === "Enter" && name.trim() && onChange({ name: name.trim().slice(0, 100) })}
      />
      {!zonderSoort && <div className="tt-seg" role="radiogroup" aria-label="Soort lijst">
        <button type="button" role="radio" aria-checked={kind === "note"} className={kind === "note" ? "on" : ""} onClick={() => onChange({ kind: "note" })}>
          <NotebookText aria-hidden /> Notities
        </button>
        <button type="button" role="radio" aria-checked={kind === "task"} className={kind === "task" ? "on" : ""} onClick={() => onChange({ kind: "task" })}>
          <SquareCheckBig aria-hidden /> {t("notities.todoLijst")}
        </button>
      </div>}
      <div className="tt-colors" role="group" aria-label="Kleur">
        {COLORS.map((c) => (
          <button key={c} type="button" className={`tt-color c-${c}` + (option.color === c ? " on" : "")} title={COLOR_LABELS[c]} aria-label={COLOR_LABELS[c]} aria-pressed={option.color === c} onClick={() => onChange({ color: c as Color })} />
        ))}
      </div>
      <label className="tt-field">
        Map
        {folderName === null ? (
          <select
            value={option.folder ?? ""}
            onChange={(e) => (e.target.value === "__new" ? setFolderName("") : onChange({ folder: e.target.value || undefined }))}
          >
            <option value="">Geen map</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            <option value="__new">Nieuwe map…</option>
          </select>
        ) : (
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
            autoFocus
            value={folderName}
            placeholder="Naam van de map"
            onChange={(e) => setFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && folderName.trim()) {
                const id = onNewFolder(folderName.trim());
                if (id) onChange({ folder: id });
                setFolderName(null);
              } else if (e.key === "Escape") setFolderName(null);
            }}
          />
        )}
      </label>
      {onMove && <MoveButtons what="lijst" onMove={onMove} />}
      {onDelen && (
        <button type="button" className="btn ghost small" onClick={onDelen}>
          <Share2 aria-hidden /> {t("lijstDelen.knop")}
        </button>
      )}
      <button type="button" className="btn ghost small danger" onClick={onDelete}>
        <Trash2 aria-hidden /> Lijst verwijderen
      </button>
      {gedeeldMet && <p className="muted pop-note small">{t("lijstDelen.verwijderVraag", { namen: gedeeldMet })}</p>}
    </div>
  );
}

/** Omhoog en Omlaag, voor wie niet sleept (toetsenbord, telefoon). */
function MoveButtons({ what, onMove }: { what: "lijst" | "map"; onMove: (dir: -1 | 1) => void }) {
  return (
    <div className="tt-move" role="group" aria-label={t(what === "lijst" ? "lijsten.volgordeLijst" : "lijsten.volgordeMap")}>
      <button type="button" className="btn ghost small" onClick={() => onMove(-1)}>
        <ArrowUp aria-hidden /> {t("lijsten.omhoog")}
      </button>
      <button type="button" className="btn ghost small" onClick={() => onMove(1)}>
        <ArrowDown aria-hidden /> {t("lijsten.omlaag")}
      </button>
      <span className="muted pop-note">{t(what === "lijst" ? "lijsten.slepenLijst" : "lijsten.slepenMap")}</span>
    </div>
  );
}

/** Map aanpassen: naam, verwijderen (de lijsten blijven, maar zonder map). */
export function FolderMenu({ name, onRename, onDelete, onMove }: { name: string; onRename: (name: string) => void; onDelete: () => void; onMove?: (dir: -1 | 1) => void }) {
  const [value, setValue] = useState(name);
  return (
    <div className="tt-list-edit">
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
        value={value}
        aria-label="Naam van de map"
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => value.trim() && value.trim() !== name && onRename(value.trim())}
        onKeyDown={(e) => e.key === "Enter" && value.trim() && onRename(value.trim())}
      />
      {onMove && <MoveButtons what="map" onMove={onMove} />}
      <button type="button" className="btn ghost small danger" onClick={onDelete}>
        <Trash2 aria-hidden /> Map verwijderen
      </button>
      <span className="muted pop-note">De lijsten in de map blijven bestaan.</span>
    </div>
  );
}

export function NewFolderButton({ onCreate }: { onCreate: (name: string) => void }) {
  const [name, setName] = useState<string | null>(null);
  if (name === null)
    return (
      <button type="button" className="btn ghost small tt-add-list" onClick={() => setName("")}>
        <FolderPlus aria-hidden /> Map
      </button>
    );
  return (
    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
      className="tt-input"
      autoFocus
      value={name}
      placeholder="Naam van de map…"
      aria-label="Naam van de nieuwe map"
      onChange={(e) => setName(e.target.value)}
      onBlur={() => setName(null)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && name.trim()) {
          onCreate(name.trim());
          setName(null);
        } else if (e.key === "Escape") setName(null);
      }}
    />
  );
}

/**
 * Titel van de notitie of taak. Opslaan gebeurt al tijdens het typen, na een korte pauze (NT-10, F6): herladen of het
 * venster sluiten laat dan geen "Naamloos" meer achter. Verlaten of Enter (dan door naar de tekst) slaat meteen op.
 */
const TITLE_PAUSE_MS = 600;
export function NoteTitle({ title: initial, editable, autoFocus, done, onSave, onEnter }: { title: string; editable: boolean; autoFocus: boolean; done?: boolean; onSave: (title: string) => void; onEnter: () => void }) {
  const [title, setTitle] = useState(initial);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setTitle(initial);
  }, [initial]);
  // Wat het laatst is opgeslagen (of binnenkwam), zodat dezelfde titel niet twee keer gaat.
  const saved = useRef(initial);
  useEffect(() => {
    if (!focused.current) saved.current = initial;
  }, [initial]);
  const latest = useRef({ title, onSave });
  latest.current = { title, onSave };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const t = latest.current.title.trim();
    if (t === saved.current) return;
    saved.current = t;
    latest.current.onSave(t);
  };
  // Wisselen van notitie of het scherm sluiten terwijl de pauze nog loopt: toch opslaan.
  useEffect(() => () => {
    if (timer.current) save();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen bij weggaan
  }, []);
  useEffect(() => {
    const flush = () => timer.current && save();
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save leest de laatste stand via refs
  }, []);
  if (!editable) return <h1 className={"tt-title" + (done ? " done" : "")}>{initial || "Naamloos"}</h1>;
  return (
    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
      className={"tt-title" + (done ? " done" : "")}
      value={title}
      autoFocus={autoFocus}
      placeholder="Titel"
      aria-label="Titel"
      onFocus={() => (focused.current = true)}
      onChange={(e) => {
        setTitle(e.target.value);
        latest.current.title = e.target.value;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(save, TITLE_PAUSE_MS);
      }}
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

/** Type voor slepen van notities en taken (lijst, bord, kalender en de lijsten in de zijbalk). */
export const DRAG = "application/x-homebase-note";

/** Bord: kolommen met kaarten; slepen naar een andere kolom kan als `onDrop` dat toestaat. */
export function NotesBoard({
  columns,
  selectedId,
  onSelect,
  renderCard,
  onDrop,
  onContextMenu,
}: {
  columns: { key: string; label: string; color?: Color | null; items: NoteItem[] }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  renderCard: (i: NoteItem) => React.ReactNode;
  onDrop?: (itemId: string, columnKey: string) => void;
  onContextMenu?: (itemId: string, e: React.MouseEvent | React.KeyboardEvent) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="tt-board">
      {columns.map((c) => (
        <section
          key={c.key}
          className={"tt-col" + (over === c.key ? " over" : "")}
          aria-label={c.label}
          onDragOver={(e) => {
            if (!onDrop || !e.dataTransfer.types.includes(DRAG)) return;
            e.preventDefault();
            setOver(c.key);
          }}
          onDragLeave={() => setOver((o) => (o === c.key ? null : o))}
          onDrop={(e) => {
            const id = e.dataTransfer.getData(DRAG);
            setOver(null);
            if (id && onDrop) onDrop(id, c.key);
          }}
        >
          <h3 className="tt-col-head">
            {c.color && <span className={`tt-dot c-${c.color}`} aria-hidden />}
            {c.label} <span className="tt-count">{c.items.length}</span>
          </h3>
          <ul>
            {c.items.map((i) => (
              <li key={i.id}>
                <div
                  role="button"
                  tabIndex={0}
                  draggable={Boolean(onDrop)}
                  onDragStart={(e) => e.dataTransfer.setData(DRAG, i.id)}
                  className={"tt-card" + (i.kind === "task" ? " task" : "") + (i.id === selectedId ? " active" : "")}
                  onClick={() => onSelect(i.id)}
                  onContextMenu={onContextMenu ? (e) => (e.preventDefault(), onContextMenu(i.id, e)) : undefined}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onSelect(i.id);
                    else if (onContextMenu && (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) (e.preventDefault(), onContextMenu(i.id, e));
                  }}
                >
                  {renderCard(i)}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const WEEKDAYS = ["ma", "di", "wo", "do", "vr", "za", "zo"];
const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

/** Kalender per maand op deadline; slepen naar een andere dag verzet de deadline, dubbelklikken maakt een taak. */
export function NotesCalendar({
  items,
  today,
  selectedId,
  onSelect,
  onMove,
  onCreate,
  onContextMenu,
}: {
  items: NoteItem[];
  today: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onMove?: (itemId: string, day: string) => void;
  onCreate?: (day: string) => void;
  onContextMenu?: (itemId: string, e: React.MouseEvent | React.KeyboardEvent) => void;
}) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [over, setOver] = useState<string | null>(null);
  const days = useMemo(() => {
    const first = `${month}-01`;
    const weekday = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
    const start = addDays(first, -weekday);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [month]);
  const byDay = useMemo(() => {
    const m = new Map<string, NoteItem[]>();
    for (const i of items) {
      const d = dueDay(i.due);
      if (d) m.set(d, [...(m.get(d) ?? []), i]);
    }
    return m;
  }, [items]);
  const shift = (n: number) => {
    const [y, mo] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, mo - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };
  const [y, mo] = month.split("-").map(Number);
  const undated = items.filter((i) => !i.due).length;
  return (
    <div className="tt-cal">
      <div className="tt-cal-head">
        <strong>{MONTHS[mo - 1]} {y}</strong>
        <button type="button" className="btn ghost small" onClick={() => shift(-1)} aria-label="Vorige maand"><ChevronLeft aria-hidden /></button>
        <button type="button" className="btn ghost small" onClick={() => setMonth(today.slice(0, 7))}>Vandaag</button>
        <button type="button" className="btn ghost small" onClick={() => shift(1)} aria-label="Volgende maand"><ChevronRight aria-hidden /></button>
        {undated > 0 && <span className="muted tt-cal-note">{undated} zonder datum</span>}
      </div>
      <div className="tt-cal-grid" role="grid">
        {WEEKDAYS.map((w) => <div key={w} className="tt-cal-wd" role="columnheader">{w}</div>)}
        {days.map((d) => (
          <div
            key={d}
            role="gridcell"
            className={"tt-cal-day" + (d.slice(0, 7) !== month ? " out" : "") + (d === today ? " today" : "") + (over === d ? " over" : "")}
            onDoubleClick={() => onCreate?.(d)}
            onDragOver={(e) => {
              if (!onMove || !e.dataTransfer.types.includes(DRAG)) return;
              e.preventDefault();
              setOver(d);
            }}
            onDragLeave={() => setOver((o) => (o === d ? null : o))}
            onDrop={(e) => {
              const id = e.dataTransfer.getData(DRAG);
              setOver(null);
              if (id && onMove) onMove(id, d);
            }}
          >
            <span className="tt-cal-num">{Number(d.slice(8))}</span>
            {(byDay.get(d) ?? []).slice(0, 4).map((i) => (
              <button
                key={i.id}
                type="button"
                draggable={Boolean(onMove)}
                onDragStart={(e) => e.dataTransfer.setData(DRAG, i.id)}
                className={"tt-cal-item" + (i.done ? " done" : "") + (i.id === selectedId ? " active" : "")}
                onClick={() => onSelect(i.id)}
                onContextMenu={onContextMenu ? (e) => (e.preventDefault(), onContextMenu(i.id, e)) : undefined}
                onKeyDown={(e) => onContextMenu && (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) && (e.preventDefault(), onContextMenu(i.id, e))}
                title={i.title}
              >
                {i.title || "Naamloos"}
              </button>
            ))}
            {(byDay.get(d)?.length ?? 0) > 4 && <span className="muted tt-cal-more">+{byDay.get(d)!.length - 4}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Prioriteit kiezen: hoog, middel, laag of geen (zoals de vlaggetjes in TickTick). */
export function PriorityMenu({ value, onChange }: { value: Priority; onChange: (p: Priority) => void }) {
  return (
    <ul className="opt-list" role="menu" aria-label="Prioriteit">
      {[...PRIORITIES, { level: 0 as Priority, name: "Geen", color: "gray" as const }].map((p) => (
        <li key={p.level}>
          <button type="button" role="menuitemradio" aria-checked={value === p.level} onClick={() => onChange(p.level)}>
            <Flag aria-hidden className={`tt-flag p-${p.level}`} /> {p.name}
            {value === p.level && <Check aria-hidden className="tt-menu-check" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Herinnering kiezen: snelle keuzes op basis van de deadline, of een eigen dag en tijd. */
export function ReminderMenu({ value, due, today, onChange }: { value: string | null; due: string | null; today: string; onChange: (v: string | null) => void }) {
  const current = reminderAt(value);
  const [custom, setCustom] = useState(current ?? `${today}T${new Date().getHours() < 17 ? String(new Date().getHours() + 1).padStart(2, "0") : "09"}:00`);
  return (
    <div className="tt-reminder">
      <ul className="opt-list" role="menu" aria-label="Herinnering">
        {reminderPresets(due, today).map((p) => (
          <li key={p.value}>
            <button type="button" role="menuitemradio" aria-checked={current === p.value} onClick={() => onChange(p.value)}>
              <Bell aria-hidden className="inline-icon" /> {p.label}
              {current === p.value && <Check aria-hidden className="tt-menu-check" />}
            </button>
          </li>
        ))}
      </ul>
      <label className="tt-field">
        Zelf kiezen
        <span className="tt-reminder-custom">
          <DateTimeInput value={custom} min={today} onChange={setCustom} aria-label="Dag en tijd van de herinnering" />
          <button type="button" className="btn small" disabled={!custom} onClick={() => custom && onChange(custom.slice(0, 16))}>Zetten</button>
        </span>
      </label>
      {value && (
        <button type="button" className="btn ghost small" onClick={() => onChange(null)}>
          <BellOff aria-hidden /> Geen herinnering
        </button>
      )}
      <span className="muted pop-note">Alleen voor jou: je krijgt een melding in Homebase (en in de app), en een mail als dat aan staat in Instellingen. Collega's zien je herinnering niet.</span>
    </div>
  );
}

/** "ma 3 dec 09:00" of "Morgen 09:00". */
export function reminderLabel(value: string | null, today: string): string {
  const at = reminderAt(value);
  return at ? `${dayLabel(at.slice(0, 10), today)} ${at.slice(11)}` : "";
}

const UNITS: { freq: RepeatFreq; one: string; many: string }[] = [
  { freq: "daily", one: "dag", many: "dagen" },
  { freq: "weekly", one: "week", many: "weken" },
  { freq: "monthly", one: "maand", many: "maanden" },
  { freq: "yearly", one: "jaar", many: "jaar" },
];
const PICK_DAYS = [1, 2, 3, 4, 5, 6, 0];
const PICK_NAMES = ["zo", "ma", "di", "wo", "do", "vr", "za"];

/** Herhaling kiezen: snelle keuzes, of zelf (elke n dagen/weken/maanden/jaar, op welke dagen, vanaf afvinken). */
export function RepeatMenu({ value, due, today, onChange }: { value: Repeat | null; due: string | null; today: string; onChange: (r: Repeat | null) => void }) {
  const [custom, setCustom] = useState<Repeat>(value ?? { freq: "weekly", interval: 1, days: [new Date(`${dueDay(due) ?? today}T12:00:00Z`).getUTCDay()] });
  const current = value;
  const toggleDay = (d: number) => {
    const days = custom.days ?? [];
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d];
    setCustom({ ...custom, days: next.length ? next : days });
  };
  return (
    <div className="tt-reminder">
      <ul className="opt-list" role="menu" aria-label="Herhalen">
        {repeatPresets(due, today).map((p) => (
          <li key={formatRepeat(p.rule)}>
            <button type="button" role="menuitemradio" aria-checked={sameRepeat(current, p.rule)} onClick={() => onChange(p.rule)}>
              <RepeatIcon aria-hidden className="inline-icon" /> {p.label}
              {sameRepeat(current, p.rule) && <Check aria-hidden className="tt-menu-check" />}
            </button>
          </li>
        ))}
      </ul>
      <div className="tt-field">
        Zelf instellen
        <span className="tt-repeat-row">
          Elke
          <input type="number" min={1} max={365} value={custom.interval} aria-label="Om de hoeveel" onChange={(e) => setCustom({ ...custom, interval: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })} />
          <select
            value={custom.freq}
            aria-label="Eenheid"
            onChange={(e) => {
              const freq = e.target.value as RepeatFreq;
              setCustom({ ...custom, freq, days: freq === "weekly" ? (custom.days?.length ? custom.days : [new Date(`${dueDay(due) ?? today}T12:00:00Z`).getUTCDay()]) : undefined });
            }}
          >
            {UNITS.map((u) => <option key={u.freq} value={u.freq}>{custom.interval === 1 ? u.one : u.many}</option>)}
          </select>
        </span>
        {custom.freq === "weekly" && (
          <span className="tt-days" role="group" aria-label="Op welke dagen">
            {PICK_DAYS.map((d) => (
              <button key={d} type="button" aria-pressed={custom.days?.includes(d) ?? false} className={custom.days?.includes(d) ? "on" : ""} onClick={() => toggleDay(d)}>
                {PICK_NAMES[d]}
              </button>
            ))}
          </span>
        )}
        <label className="tt-check-label">
          <input type="checkbox" checked={Boolean(custom.fromDone)} onChange={(e) => setCustom({ ...custom, fromDone: e.target.checked || undefined })} />
          Vanaf het afvinken rekenen (niet vanaf de deadline)
        </label>
        <button type="button" className="btn small" onClick={() => onChange(custom)}>
          {repeatLabel(custom, due)} zetten
        </button>
      </div>
      {value && (
        <button type="button" className="btn ghost small" onClick={() => onChange(null)}>
          Niet meer herhalen
        </button>
      )}
      <span className="muted pop-note">
        {t("notities.herhalenUitleg")}
      </span>
    </div>
  );
}

/** Labels kiezen bij een notitie of to-do (#35): aanvinken, of een nieuw label maken door een naam te typen. */
export function LabelPicker({ labels, selected, onToggle, onCreate, canCreate }: { labels: Option[]; selected: string[]; onToggle: (id: string) => void; onCreate: (name: string) => void; canCreate: boolean }) {
  const [query, setQuery] = useState("");
  const q = query.trim().replace(/^#/, "");
  const shown = q ? labels.filter((l) => l.name.toLowerCase().includes(q.toLowerCase())) : labels;
  const exact = labels.some((l) => l.name.toLowerCase() === q.toLowerCase());
  return (
    <div className="tt-label-picker">
      {canCreate || labels.length ? (
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
          autoFocus
          className="tt-input"
          value={query}
          placeholder={canCreate ? t("labels.nieuw") : t("labels.zetten")}
          aria-label={canCreate ? t("labels.nieuwLabel") : t("labels.zetten")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !q) return;
            e.preventDefault();
            const hit = labels.find((l) => l.name.toLowerCase() === q.toLowerCase());
            if (hit) onToggle(hit.id);
            else if (canCreate) onCreate(q.slice(0, 40));
            setQuery("");
          }}
        />
      ) : null}
      <ul className="opt-list" role="group" aria-label={t("labels.zetten")}>
        {shown.map((l) => {
          const on = selected.includes(l.id);
          return (
            <li key={l.id}>
              <button type="button" role="menuitemcheckbox" aria-checked={on} onClick={() => onToggle(l.id)}>
                <span className={`tt-dot c-${l.color}`} aria-hidden /> {l.name}
                {on && <Check aria-hidden className="tt-label-check" />}
              </button>
            </li>
          );
        })}
        {q && !exact && canCreate && (
          <li>
            <button type="button" onClick={() => (onCreate(q.slice(0, 40)), setQuery(""))}>
              <Plus aria-hidden className="inline-icon" /> {t("labels.maken", { naam: q.slice(0, 40) })}
            </button>
          </li>
        )}
        {!labels.length && !q && <li className="muted tt-menu-note">{t("labels.geen")}</li>}
      </ul>
    </div>
  );
}

/** Label aanpassen in de zijbalk: naam, kleur, verwijderen. */
export function LabelMenu({ label, onChange, onDelete }: { label: Option; onChange: (patch: Partial<Option>) => void; onDelete: () => void }) {
  const [name, setName] = useState(label.name);
  const save = () => name.trim() && name.trim() !== label.name && onChange({ name: name.trim().replace(/^#/, "").slice(0, 40) });
  return (
    <div className="tt-list-edit">
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
        value={name}
        aria-label={t("labels.naam")}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && save()}
      />
      <div className="tt-colors" role="group" aria-label="Kleur">
        {COLORS.map((c) => (
          <button key={c} type="button" className={`tt-color c-${c}` + (label.color === c ? " on" : "")} title={COLOR_LABELS[c]} aria-label={COLOR_LABELS[c]} aria-pressed={label.color === c} onClick={() => onChange({ color: c as Color })} />
        ))}
      </div>
      <button type="button" className="btn ghost small danger" onClick={onDelete}>
        <Trash2 aria-hidden /> {t("labels.verwijderen")}
      </button>
    </div>
  );
}

/** Het labelicoon voor in de zijbalk, in de kleur van het label. */
export function LabelIcon({ color }: { color: Option["color"] }) {
  return <Tag aria-hidden className={`tt-list-icon tt-ink c-${color}`} />;
}

/** Subtaken bij een taak (#36): afvinken, openen en er snel een bij typen (Enter, en je blijft in het veld). */
export function SubtaskList({
  items,
  canAdd,
  editable,
  today,
  onAdd,
  onToggle,
  onOpen,
}: {
  items: NoteItem[];
  canAdd: boolean;
  editable: (i: NoteItem) => boolean;
  today: string;
  onAdd: (regel: Regel, terug: Terug) => Promise<void> | void;
  onToggle: (i: NoteItem) => void;
  onOpen: (i: NoteItem) => void;
}) {
  const [open, setOpen] = useState(false);
  // Snel achter elkaar typen: op volgorde bewaren, zonder een Enter te missen.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  if (!items.length && !canAdd) return null;
  const done = items.filter((i) => i.done).length;
  const add = (regel: Regel, terug: Terug) => {
    queue.current = queue.current.then(() => onAdd(regel, terug)).catch(() => void terug.herstel());
  };
  if (!items.length && !open)
    return (
      <button type="button" className="btn ghost small tt-sub-start" onClick={() => setOpen(true)}>
        <ListChecks aria-hidden /> {t("subtaken.toevoegen")}
      </button>
    );
  return (
    <section className="tt-subtasks" aria-label={t("subtaken.kop")}>
      <p className="tt-subtasks-head">
        {t("subtaken.kop")}
        {items.length > 0 && <span className="muted">{done}/{items.length}</span>}
      </p>
      {items.length > 0 && (
        <ul>
          {items.map((i) => (
            <li key={i.id} className={i.done ? "done" : undefined}>
              <CheckButton done={i.done} priority={i.priority} disabled={!editable(i)} onToggle={() => onToggle(i)} label={i.done ? "Weer openzetten" : "Afvinken"} />
              <button type="button" className="tt-sub-title" onClick={() => onOpen(i)} title={t("subtaken.openen")}>
                {i.title || "Naamloos"}
              </button>
              {i.due && <DueLabel due={i.due} today={today} done={i.done} />}
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <label className="tt-sub-add">
          <Plus aria-hidden />
          <Invoerregel
            plek={{ vandaag: today }}
            autoFocus={open && !items.length}
            placeholder={t("subtaken.toevoegen")}
            aria-label={t("subtaken.toevoegenUitleg")}
            title={t("subtaken.toevoegenUitleg")}
            onSubmit={add}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.currentTarget.value) e.currentTarget.blur();
            }}
          />
        </label>
      )}
    </section>
  );
}
