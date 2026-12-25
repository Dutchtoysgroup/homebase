"use client";

import { useMemo, useRef, useState } from "react";
import { Chips, ChipsGelezen, useInvoer } from "@/components/Invoerregel";
import { bordOpties, waardenUit } from "@/lib/bord-invoer";
import { vandaag } from "@/lib/datum";
import type { Props } from "@/lib/db-model";
import { parseLine } from "@/lib/invoer-model";
import { t } from "@/lib/teksten";
import type { Toevoegen } from "./nieuw-item";

const AT = /(^|\s)@\S/;

/**
 * De eerste naam van een item dat net met "+ Nieuw item" of N is gemaakt. Leest een dag en @naam, met dezelfde chips als
 * "+ item toevoegen" (besluit 30). Later hernoemen leest niets: dan is het gewoon een naam.
 */
export function NieuweNaam({ naam, leest, onKlaar, onToets }: {
  /** De naam die het item nu heeft; laat je die staan (of het veld leeg), dan verandert er niets. */
  naam: string;
  leest: Pick<Toevoegen, "kolommen" | "personen" | "haalPersonen">;
  /** Het veld is verlaten. Zonder `nieuw` blijft de naam zoals hij was. */
  onKlaar: (nieuw: Promise<{ titel: string; props: Props }> | { titel: string; props: Props } | null) => void;
  /** Enter of Escape: na het verlaten van het veld. */
  onToets: () => void;
}) {
  const veld = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(naam);
  // Zelf bijhouden: de rij tekent niet opnieuw als de namen binnen zijn.
  const [personen, setPersonen] = useState(leest.personen);
  const dag = vandaag();
  const { kolommen } = leest;
  const opties = useMemo(() => bordOpties(kolommen, personen ?? []), [kolommen, personen]);
  const invoer = useInvoer({ vandaag: dag }, opties);
  const heeftChips = invoer.regel.stukken.length > 0;

  const klaar = (value: string) => {
    if (!value.trim() || value === naam) return onKlaar(null);
    const { regel, stand } = invoer.neem(value);
    const uit = (r: typeof regel) => ({ titel: r.titel || value, props: waardenUit(r, kolommen) });
    if (kolommen.persoon && !personen && AT.test(value))
      // Sneller getypt dan de namen er zijn: even wachten, zodat @Nikita niet als tekst blijft staan.
      return onKlaar(leest.haalPersonen().catch(() => []).then((p) => uit(parseLine(value.trim(), { vandaag: dag }, { ...bordOpties(kolommen, p), weg: stand.weg }))));
    onKlaar(uit(regel));
  };

  return (
    <span className="mb-add-wrap">
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
        ref={veld}
        className="cell-input"
        autoFocus
        defaultValue={naam}
        aria-label={t("bordInvoer.naam")}
        onFocus={(e) => text === naam && e.currentTarget.select()}
        onInput={(e) => {
          const { value } = e.currentTarget;
          setText(value);
          invoer.typ(value);
          if (kolommen.persoon && !personen && AT.test(value)) leest.haalPersonen().then(setPersonen, () => {});
        }}
        onBlur={(e) => klaar(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || invoer.backspace(e)) return;
          if (e.key !== "Enter" && e.key !== "Escape") return;
          if (e.key === "Escape") e.currentTarget.value = naam;
          e.currentTarget.blur();
          onToets();
        }}
      />
      {heeftChips && (
        <span className="mb-add-chips">
          <span className="mb-add-spiegel" aria-hidden>{text}</span>
          <span className="mb-add-rij"><Chips invoer={invoer} vandaag={dag} naKlik={() => veld.current?.focus()} /></span>
        </span>
      )}
      <ChipsGelezen invoer={invoer} vandaag={dag} />
    </span>
  );
}
