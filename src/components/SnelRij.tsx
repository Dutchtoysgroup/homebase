"use client";

import { CalendarClock, Sun, Sunrise } from "lucide-react";
import { t } from "@/lib/teksten";

/**
 * De drie keuzes die je het vaakst maakt, als één rij bovenaan het menu van een regel (⋯, of lang drukken op een
 * telefoon): Mijn dag, Morgen en Volgende week. Wat Morgen en Volgende week doen, bepaalt de lijst: een eigen to-do krijgt
 * die dag, bij een item krijg alleen jij dan een herinnering (de teamdeadline blijft bij Verzetten), en een melding gaat
 * op later. `uitleg` zegt dat erbij, voor wie aanwijst en voor een schermlezer.
 */
export function SnelRij({ mijnDag, morgen, volgendeWeek, uitleg }: {
  mijnDag: { aan?: boolean; uit?: boolean; titel?: string; run: () => void };
  morgen: () => void;
  volgendeWeek: () => void;
  uitleg?: string;
}) {
  const knop = (Icon: React.ElementType, label: string, run: () => void, titel?: string, extra: { disabled?: boolean; className?: string } = {}) => (
    <button type="button" role="menuitem" className={"snelrij-knop" + (extra.className ?? "")} disabled={extra.disabled} title={titel} aria-label={titel ? `${label}: ${titel}` : undefined} onClick={run}>
      <Icon aria-hidden /> <span>{label}</span>
    </button>
  );
  return (
    <div className="snelrij" role="group" aria-label={t("snelrij.titel")}>
      {knop(Sun, t("snelrij.mijnDag"), mijnDag.run, mijnDag.titel ?? (mijnDag.aan ? t("snelrij.vanMijnDag") : undefined), { disabled: mijnDag.uit, className: mijnDag.aan ? " is-aan" : "" })}
      {knop(Sunrise, t("snelrij.morgen"), morgen, uitleg)}
      {knop(CalendarClock, t("snelrij.volgendeWeek"), volgendeWeek, uitleg)}
    </div>
  );
}
