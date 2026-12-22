"use client";

import { useEffect, useRef } from "react";
import { Archive, Check, Info, X } from "lucide-react";
import { t as tx } from "@/lib/teksten";

export type Choice = { id: string; name: string; color?: string };
export type FinishChoices = { done: Choice[]; closed: Choice[]; archive: boolean };

/**
 * Wat er met een item gebeurt als je het afvinkt: afronden (met de klaar-status als er meer zijn), of anders een
 * gesloten status (zoals Geannuleerd) of archiveren. Twee vaste regels met een label ervoor, zodat je in één blik ziet
 * wat kan; de toelichting (andere eigenaren, open subitems) staat er klein onder. Escape of het kruisje: niets doen.
 */
export function FinishPanel({ title, message, choices, onDone, onClose, onArchive, onCancel }: {
  title: string;
  message: string | null;
  choices: FinishChoices;
  onDone: (o: Choice | null) => void;
  onClose: (o: Choice) => void;
  onArchive: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button[data-first]")?.focus();
  }, []);
  const many = choices.done.length > 1;
  const other = choices.closed.length > 0 || choices.archive;
  return (
    <div
      ref={ref}
      className="mw-finish rij-onder"
      role="group"
      aria-label={tx("afvinken.titelVan", { titel: title })}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="mw-finish-row">
        <span className="mw-finish-label">{tx("afvinken.afrondenAls")}</span>
        <div className="mw-finish-opts">
          {many ? (
            choices.done.map((o, i) => (
              <button key={o.id} type="button" data-first={i === 0 || undefined} className={`mw-choice chip c-${o.color ?? "gray"}`} onClick={() => onDone(o)}>
                <Check aria-hidden /> {o.name}
              </button>
            ))
          ) : (
            <button type="button" data-first className="btn primary small" onClick={() => onDone(null)}>
              <Check aria-hidden /> {choices.done[0]?.name ?? tx("afvinken.afronden")}
            </button>
          )}
        </div>
        <button type="button" className="icon-btn mw-finish-x" aria-label={tx("afvinken.sluiten")} title={tx("afvinken.sluiten")} onClick={onCancel}>
          <X aria-hidden />
        </button>
      </div>
      {other && (
        <div className="mw-finish-row">
          <span className="mw-finish-label">{tx("afvinken.of")}</span>
          <div className="mw-finish-opts">
            {choices.closed.map((o) => (
              <button key={o.id} type="button" className={`mw-choice chip c-${o.color ?? "gray"}`} onClick={() => onClose(o)}>
                {o.name}
              </button>
            ))}
            {choices.archive && (
              <button type="button" className="mw-choice mw-choice-plain" onClick={onArchive}>
                <Archive aria-hidden /> {tx("afvinken.archiveren")}
              </button>
            )}
          </div>
        </div>
      )}
      {message && (
        <p className="mw-finish-note">
          <Info aria-hidden /> {message}
        </p>
      )}
    </div>
  );
}
