"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { isoToNl, monthGrid, NL_MONTHS, NL_WEEKDAYS, parseNlDate, parseNlTime, shiftDay, withinRange } from "@/lib/date-input-model";
import { t } from "@/lib/teksten";

/**
 * Datumveld dat altijd dag-maand-jaar toont (dd-mm-jjjj), wat de taal van de computer ook is. Typen mag
 * (9-12, 09122026, 9/12/26), of kies in de kalender (week begint op maandag). De waarde is JJJJ-MM-DD of "".
 *
 * Gecontroleerd met `value` + `onChange`, of in een gewoon formulier met `name` (+ `defaultValue`): dan gaat de
 * waarde als JJJJ-MM-DD mee in een verborgen veld. De kalender staat buiten het veld (portal) met data-nested-pop,
 * zodat een Popover of menu eromheen niet sluit als je erin klikt.
 */
export function DateInput({
  value,
  defaultValue,
  onChange,
  name,
  min,
  max,
  required,
  disabled,
  id,
  autoFocus,
  className = "",
  "aria-label": ariaLabel,
}: {
  value?: string | null;
  defaultValue?: string | null;
  onChange?: (iso: string) => void;
  name?: string;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  autoFocus?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  const controlled = value !== undefined;
  const [local, setLocal] = useState((defaultValue ?? "").slice(0, 10));
  const iso = controlled ? (value ?? "").slice(0, 10) : local;
  const [text, setText] = useState(isoToNl(iso));
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const hidden = useRef<HTMLInputElement>(null);

  // Van buiten veranderd (of na het typen): het veld laat de nette dd-mm-jjjj zien.
  useEffect(() => {
    if (!editing) setText(isoToNl(iso));
  }, [iso, editing]);
  useEffect(() => {
    if (hidden.current) hidden.current.value = iso;
  }, [iso]);

  const set = (next: string) => {
    if (hidden.current) hidden.current.value = next; // meteen, zodat een formulier dat nu verstuurt de goede dag heeft
    if (!controlled) setLocal(next);
    setText(isoToNl(next));
    if (next !== iso) onChange?.(next);
  };

  /** Getypte tekst vastleggen; klopt hij niet (of valt hij buiten min/max), dan terug naar de vorige waarde. */
  const commit = (raw: string) => {
    const parsed = parseNlDate(raw);
    if (parsed === null || (parsed && !withinRange(parsed, min, max))) {
      setText(isoToNl(iso));
      return false;
    }
    set(parsed);
    return true;
  };

  return (
    <span ref={wrap} className={"date-input " + className}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        data-bwignore
        data-form-type="other"
        placeholder={t("datum.plaats")}
        aria-label={ariaLabel}
        title={t("datum.uitleg")}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        value={text}
        maxLength={10}
        onFocus={() => setEditing(true)}
        onChange={(e) => {
          setText(e.target.value);
          // Een volledige datum telt meteen (handig in filters); de rest bij Enter of als je het veld verlaat.
          if (/^\d{1,2}[\s./-]\d{1,2}[\s./-]\d{4}$/.test(e.target.value.trim())) {
            const parsed = parseNlDate(e.target.value);
            if (parsed && withinRange(parsed, min, max) && parsed !== iso) {
              if (hidden.current) hidden.current.value = parsed;
              if (!controlled) setLocal(parsed);
              onChange?.(parsed);
            }
          }
        }}
        onBlur={(e) => {
          setEditing(false);
          commit(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const parsed = parseNlDate(e.currentTarget.value);
            // Verandert de dag nog, dan eerst vastleggen; nog een keer Enter verstuurt het formulier.
            if (parsed !== iso) {
              e.preventDefault();
              commit(e.currentTarget.value);
            }
          } else if (e.key === "ArrowDown" && e.altKey) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      />
      <button
        type="button"
        className="date-input-btn"
        tabIndex={-1}
        disabled={disabled}
        aria-label={t("datum.kalender")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        <CalendarDays aria-hidden />
      </button>
      {name && <input ref={hidden} type="hidden" name={name} defaultValue={iso} />}
      {open && (
        <Calendar
          anchor={wrap}
          value={iso}
          min={min}
          max={max}
          onPick={(d) => {
            set(d);
            setOpen(false);
            wrap.current?.querySelector("input")?.focus();
          }}
          onClose={() => {
            setOpen(false);
            wrap.current?.querySelector("input")?.focus();
          }}
        />
      )}
    </span>
  );
}

const todayIso = () => new Date().toLocaleDateString("sv-SE");

/** Maandkalender (maandag eerst) onder het veld. Pijltjes lopen door de dagen, PageUp/PageDown door de maanden. */
function Calendar({
  anchor,
  value,
  min,
  max,
  onPick,
  onClose,
}: {
  anchor: RefObject<HTMLElement | null>;
  value: string;
  min?: string;
  max?: string;
  onPick: (iso: string) => void;
  onClose: () => void;
}) {
  const today = todayIso();
  const [focus, setFocus] = useState(value || (withinRange(today, min, max) ? today : (min || max || today).slice(0, 10)));
  const [y, m] = [Number(focus.slice(0, 4)), Number(focus.slice(5, 7))];
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const WIDTH = 264;

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const h = panel.current?.offsetHeight ?? 0;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8));
      const below = r.bottom + 4;
      setPos({ top: below + h > window.innerHeight - 8 && r.top - h - 4 > 8 ? r.top - h - 4 : below, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);

  useEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus({ preventScroll: true });
  }, [focus]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [anchor, onClose]);

  const shiftMonth = (by: number) => {
    const d = new Date(Date.UTC(y, m - 1 + by, 1));
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    setFocus(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(Number(focus.slice(8)), last)).padStart(2, "0")}`);
  };

  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in step) (e.preventDefault(), setFocus(shiftDay(focus, step[e.key])));
    else if (e.key === "PageUp") (e.preventDefault(), shiftMonth(-1));
    else if (e.key === "PageDown") (e.preventDefault(), shiftMonth(1));
    else if (e.key === "Escape") (e.preventDefault(), onClose());
  };

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label={t("datum.kalender")}
      data-nested-pop
      className="popover cal-pop"
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: WIDTH }}
      onKeyDown={onKey}
    >
      <div className="cal-pop-head">
        <button type="button" className="icon-btn" aria-label={t("datum.vorigeMaand")} onClick={() => shiftMonth(-1)}>
          <ChevronLeft aria-hidden />
        </button>
        <strong aria-live="polite">{NL_MONTHS[m - 1]} {y}</strong>
        <button type="button" className="icon-btn" aria-label={t("datum.volgendeMaand")} onClick={() => shiftMonth(1)}>
          <ChevronRight aria-hidden />
        </button>
      </div>
      <div className="cal-pop-grid" role="grid">
        {NL_WEEKDAYS.map((d) => (
          <span key={d} className="cal-pop-wd" role="columnheader">{d}</span>
        ))}
        {monthGrid(y, m).map(({ iso, inMonth }) => {
          const allowed = withinRange(iso, min, max);
          return (
            <button
              key={iso}
              type="button"
              data-day={iso}
              tabIndex={iso === focus ? 0 : -1}
              disabled={!allowed}
              aria-pressed={iso === value}
              aria-label={`${Number(iso.slice(8))} ${NL_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`}
              className={"cal-pop-day" + (inMonth ? "" : " out") + (iso === today ? " today" : "") + (iso === value ? " on" : "")}
              onClick={() => onPick(iso)}
            >
              {Number(iso.slice(8))}
            </button>
          );
        })}
      </div>
      <div className="cal-pop-foot">
        <button type="button" className="btn ghost small" disabled={!withinRange(today, min, max)} onClick={() => onPick(today)}>
          {t("datum.vandaag")}
        </button>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Tijdveld in 24 uur (UU:MM), ook op een computer in het Engels (geen AM/PM). Typen mag als 9, 930, 9:30 of 9.30.
 */
export function TimeInput({
  value,
  onChange,
  required,
  disabled,
  id,
  className = "",
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (time: string) => void;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(value);
  }, [value, editing]);
  const commit = (raw: string) => {
    const parsed = parseNlTime(raw);
    if (parsed === null || (required && !parsed)) return setText(value);
    setText(parsed);
    if (parsed !== value) onChange(parsed);
  };
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      data-1p-ignore
      data-lpignore="true"
      data-bwignore
      data-form-type="other"
      className={"time-input " + className}
      placeholder={t("datum.tijdPlaats")}
      aria-label={ariaLabel}
      required={required}
      disabled={disabled}
      maxLength={5}
      value={text}
      onFocus={(e) => (setEditing(true), e.currentTarget.select())}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim();
        if (/^\d{1,2}[:.]\d{2}$/.test(v)) {
          const parsed = parseNlTime(v);
          if (parsed && parsed !== value) onChange(parsed);
        }
      }}
      onBlur={(e) => (setEditing(false), commit(e.target.value))}
      onKeyDown={(e) => {
        if (e.key === "Enter" && parseNlTime(e.currentTarget.value) !== value) {
          e.preventDefault();
          commit(e.currentTarget.value);
        }
      }}
    />
  );
}

/** Dag en tijd samen; waarde JJJJ-MM-DDTUU:MM of "". */
export function DateTimeInput({
  value,
  onChange,
  min,
  defaultTime = "09:00",
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  defaultTime?: string;
  "aria-label"?: string;
}) {
  const day = value.slice(0, 10);
  const time = value.length >= 16 ? value.slice(11, 16) : "";
  return (
    <span className="datetime-input" role="group" aria-label={ariaLabel}>
      <DateInput value={day} min={min?.slice(0, 10)} aria-label={t("datum.datum")} onChange={(d) => onChange(d ? `${d}T${time || defaultTime}` : "")} />
      <TimeInput value={time} aria-label={t("datum.tijd")} disabled={!day} onChange={(tm) => day && onChange(`${day}T${tm || defaultTime}`)} />
    </span>
  );
}
