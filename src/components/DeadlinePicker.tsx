"use client";

import { useRef, type ReactNode } from "react";
import { CalendarDays, CalendarX, Sunrise, Sun, CalendarClock } from "lucide-react";
import { Popover } from "@/components/database/Popover";
import { postponeChoices } from "@/lib/my-work-model";
import { t } from "@/lib/teksten";

const shortDay = new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short" });
const fmt = (day: string) => shortDay.format(new Date(`${day}T12:00:00`));
const ICONS = { today: Sun, tomorrow: Sunrise, nextWeek: CalendarClock } as const;
const LABELS = { today: "verzetten.vandaag", tomorrow: "verzetten.morgen", nextWeek: "verzetten.volgendeWeek" } as const;

/**
 * De deadline verzetten (1.60): vandaag, morgen, volgende week of een eigen dag. Schrijft altijd naar het echte
 * deadlineveld (zie rescheduleMyWork), zodat Mijn werk, het bord en de herinneringen hetzelfde zeggen.
 */
export function DeadlinePicker({ trigger, label, current, today, onPick, onClear, triggerClassName, note }: {
  trigger: ReactNode;
  label: string;
  current: string | null;
  today: string;
  onPick: (day: string) => void;
  /** De datum weghalen, als dat hier kan. */
  onClear?: () => void;
  triggerClassName?: string;
  /** Kleine uitleg onderaan, bijvoorbeeld dat het voor het hele team geldt. */
  note?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Popover label={label} trigger={trigger} triggerClassName={triggerClassName} width={290}>
      {(close) => (
        <div className="menu deadline-picker">
          {postponeChoices(today).map((c) => {
            const Icon = ICONS[c.key];
            return (
              <button key={c.key} type="button" className="menu-item" disabled={c.day === current} onClick={() => (close(), onPick(c.day))}>
                <Icon aria-hidden /> {t(LABELS[c.key])} <span className="muted">{fmt(c.day)}</span>
              </button>
            );
          })}
          {onClear && (
            <button type="button" className="menu-item" onClick={() => (close(), onClear())}>
              <CalendarX aria-hidden /> {t("verzetten.geenDatum")}
            </button>
          )}
          <form
            className="deadline-picker-own"
            onSubmit={(e) => {
              e.preventDefault();
              const day = input.current?.value;
              if (day) (close(), onPick(day));
            }}
          >
            <CalendarDays aria-hidden />
            <input ref={input} type="date" defaultValue={current ?? ""} aria-label={t("verzetten.eigenDag")} />
            <button type="submit" className="btn small">{t("verzetten.opslaan")}</button>
          </form>
          {note && <p className="muted pop-note">{note}</p>}
        </div>
      )}
    </Popover>
  );
}
