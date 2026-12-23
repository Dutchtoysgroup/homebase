"use client";

import { useState } from "react";

export interface VraagVeld {
  naam: string;
  label: string;
  begin?: string;
  soort?: "text" | "url";
  /** Een voorbeeld in het lege veld. */
  voorbeeld?: string;
  /** Mag leeg blijven. */
  leegMag?: boolean;
  max?: number;
}

/**
 * Eén of twee korte vragen in een venster of menu dat al open is (in plaats van een vraagvenster van de browser): een
 * naam, een link. Enter of de knop is klaar. Geeft `onKlaar` een tekst terug, dan staat die eronder en blijft alles
 * staan; je kunt intussen gewoon doortypen.
 */
export function VraagVelden({ velden, knop, onKlaar }: { velden: VraagVeld[]; knop: string; onKlaar: (waarden: Record<string, string>) => string | null | void | Promise<string | null | void> }) {
  const [waarden, setWaarden] = useState<Record<string, string>>(() => Object.fromEntries(velden.map((v) => [v.naam, v.begin ?? ""])));
  const [fout, setFout] = useState<string | null>(null);
  const [bezig, setBezig] = useState(false);
  return (
    <form
      className="pop-form"
      onSubmit={async (e) => {
        e.preventDefault();
        // Het venster zit voor React in het formulier eromheen: dat mag niet ook verzenden.
        e.stopPropagation();
        if (bezig) return;
        setBezig(true);
        setFout(null);
        try {
          setFout((await onKlaar(Object.fromEntries(Object.entries(waarden).map(([k, v]) => [k, v.trim()])))) ?? null);
        } finally {
          setBezig(false);
        }
      }}
    >
      {velden.map((v, i) => (
        <label key={v.naam}>
          {v.label}
          <input
            className="pop-input" autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            inputMode={v.soort === "url" ? "url" : undefined}
            autoFocus={i === 0}
            required={!v.leegMag}
            maxLength={v.max}
            placeholder={v.voorbeeld}
            value={waarden[v.naam] ?? ""}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const { value } = e.target;
              setWaarden((w) => ({ ...w, [v.naam]: value }));
              setFout(null);
            }}
          />
        </label>
      ))}
      {fout && <p className="pop-note share-error" role="alert">{fout}</p>}
      <button type="submit" className={"btn primary small" + (bezig ? " is-pending" : "")} aria-busy={bezig || undefined}>{knop}</button>
    </form>
  );
}
