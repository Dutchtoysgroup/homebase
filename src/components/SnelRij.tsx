"use client";

import { CalendarClock, Sun, SunDim, Sunrise } from "lucide-react";
import { t } from "@/lib/teksten";

/**
 * De drie keuzes die je het vaakst maakt, als één rij bovenaan het menu van een regel (⋯, of lang drukken op een
 * telefoon): Mijn dag, Morgen en Volgende week. Wat Morgen en Volgende week doen, bepaalt de lijst: een eigen to-do krijgt
 * die dag, bij een item krijg alleen jij dan een herinnering (de teamdeadline blijft bij Verzetten), en een melding gaat
 * op later. `uitleg` zegt dat erbij, voor wie aanwijst en voor een schermlezer.
 */
export function SnelRij({ mijnDag, morgen, volgendeWeek, uitleg, laterUit = false, rol }: {
  mijnDag: { aan?: boolean; uit?: boolean; titel?: string; run: () => void };
  morgen: () => void;
  volgendeWeek: () => void;
  uitleg?: string;
  /** Een dag kiezen kan hier niet (je mag de to-do niet aanpassen). */
  laterUit?: boolean;
  /** Staat de rij in een echt menu (role="menu"), dan zijn het menukeuzes. */
  rol?: "menuitem";
}) {
  const knop = (Icon: React.ElementType, label: string, run: () => void, titel?: string, extra: { disabled?: boolean; className?: string } = {}) => (
    <button type="button" role={rol} className={"snelrij-knop" + (extra.className ?? "")} disabled={extra.disabled} title={titel} aria-label={titel ? `${label}: ${titel}` : undefined} onClick={run}>
      <Icon aria-hidden /> <span>{label}</span>
    </button>
  );
  return (
    <div className="snelrij" role="group" aria-label={t("snelrij.titel")}>
      {knop(mijnDag.aan ? SunDim : Sun, t(mijnDag.aan ? "snelrij.vanMijnDag" : "snelrij.mijnDag"), mijnDag.run, mijnDag.titel, { disabled: mijnDag.uit, className: mijnDag.aan ? " is-aan" : "" })}
      {knop(Sunrise, t("snelrij.morgen"), morgen, uitleg, { disabled: laterUit })}
      {knop(CalendarClock, t("snelrij.volgendeWeek"), volgendeWeek, uitleg, { disabled: laterUit })}
    </div>
  );
}
