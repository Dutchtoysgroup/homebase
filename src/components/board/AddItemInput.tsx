"use client";

import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { CopyCheck, ListPlus } from "lucide-react";
import { openItem } from "@/components/ItemPanel";
import { Chips, ChipsGelezen, useInvoer } from "@/components/Invoerregel";
import { bordOpties } from "@/lib/bord-invoer";
import { vandaag } from "@/lib/datum";
import { parseLine, plakRegels, type Opties, type Regel } from "@/lib/invoer-model";
import { similarTitles, type SimilarCandidate } from "@/lib/similar-titles";
import { t } from "@/lib/teksten";
import type { Toevoegen } from "./nieuw-item";

export type SimilarItem = SimilarCandidate & { hint?: string };

const LEEST_NIETS: Opties = { datum: false, prioriteit: false };
const AT = /(^|\s)@\S/;
/** De vraag na het plakken staat onder het veld; onderaan het scherm schuift hij net in beeld. */
const inBeeld = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });
/** Zoveel regels plak je in één keer; elke regel wordt een eigen item. */
const MAX_REGELS = 100;

/**
 * Nieuw item of subitem. Laat de browser het concept bewaren; pas bij bevestigen verandert de tabel. Met `similar`
 * (1.60) zie je tijdens het typen welke items er al op lijken, zodat er geen dubbele ontstaan; klik om dat item te
 * openen. Enter voegt gewoon toe en het veld blijft klaar voor het volgende item (Shift+Enter doet hetzelfde).
 *
 * Met `leest` (besluit 30) wordt een getypte dag of `@naam` een chip achter je tekst, die de kolom vult; zonder zo'n
 * woord ziet de regel eruit als altijd. Met `plakken` vraagt het plakken van een lijst of elke regel een item wordt.
 */
export function AddItemInput({ label, placeholder, autoFocus, onAdd, similar, leest, plakken, subitems }: {
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  onAdd: (items: { titel: string; regel?: Regel }[]) => void;
  similar?: SimilarItem[];
  leest?: Pick<Toevoegen, "kolommen" | "personen" | "haalPersonen">;
  /** Vraag bij het plakken van een lijst of elke regel een item wordt. Zonder: plakken maakt één regel. */
  plakken?: boolean;
  /** Dit veld maakt subitems: dan zegt de vraag na het plakken dat ook. */
  subitems?: boolean;
}) {
  const [text, setText] = useState("");
  const [plak, setPlak] = useState<ReturnType<typeof plakRegels>>(null);
  const veld = useRef<HTMLInputElement>(null);
  const boxId = useId();
  const dag = vandaag();
  const opties = useMemo(() => (leest ? bordOpties(leest.kolommen, leest.personen ?? []) : LEEST_NIETS), [leest]);
  const invoer = useInvoer({ vandaag: dag }, opties);
  const heeftChips = invoer.regel.stukken.length > 0;
  // Dubbelen zoeken op de naam zoals hij wordt, dus zonder "morgen" of "@Nikita".
  const deferred = useDeferredValue(heeftChips ? invoer.regel.titel : text);
  const matches = useMemo(() => (similar?.length ? similarTitles(deferred, similar) : []), [deferred, similar]);
  const typ = (value: string) => {
    setText(value);
    invoer.typ(value);
    if (leest?.kolommen.persoon && !leest.personen && AT.test(value)) void leest.haalPersonen();
  };
  const leeg = () => {
    if (veld.current) veld.current.value = "";
    setText("");
    invoer.zet({ tekst: "", weg: [], plekWeg: false });
  };
  const submit = (input: HTMLInputElement) => {
    const { regel, stand } = invoer.neem(input.value);
    leeg();
    if (!stand.tekst.trim()) return;
    if (leest?.kolommen.persoon && !leest.personen && AT.test(stand.tekst)) {
      // Sneller getypt dan de namen er zijn: even wachten, zodat @Nikita niet als tekst blijft staan.
      const { kolommen, haalPersonen } = leest;
      void haalPersonen().then((personen) => {
        const klaar = parseLine(stand.tekst.trim(), { vandaag: dag }, { ...bordOpties(kolommen, personen), weg: stand.weg });
        onAdd([{ titel: klaar.titel, regel: klaar }]);
      });
      return;
    }
    onAdd([{ titel: regel.titel, regel }]);
  };
  const regels = plak?.regels.slice(0, MAX_REGELS) ?? [];
  const maakRegels = () => {
    setPlak(null);
    onAdd(regels.map((titel) => ({ titel })));
    veld.current?.focus();
  };
  const alsEenRegel = () => {
    const input = veld.current;
    if (!input || !plak) return;
    input.focus();
    input.setRangeText(plak.regels.join(" ").slice(0, 300), input.selectionStart ?? 0, input.selectionEnd ?? 0, "end");
    typ(input.value);
    setPlak(null);
  };
  return (
    <span className="mb-add-wrap">
      <input
        ref={veld}
        autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
        className="mb-add-input"
        placeholder={placeholder}
        aria-label={label}
        autoFocus={autoFocus}
        aria-describedby={plak ? `${boxId}-plak` : matches.length ? boxId : undefined}
        onInput={(e) => typ(e.currentTarget.value)}
        onPaste={(e) => {
          const lijst = plakken ? plakRegels(e.clipboardData.getData("text/plain")) : null;
          if (!lijst) return;
          e.preventDefault();
          setPlak(lijst);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || invoer.backspace(e)) return;
          if (e.key === "Enter") {
            if (!plak) return submit(e.currentTarget);
            e.preventDefault();
            maakRegels();
          }
          if (e.key === "Escape") {
            if (plak) return setPlak(null);
            leeg();
          }
        }}
        onBlur={(e) => {
          // Naar de knoppen van de vraag (met Tab): dan wacht het veld.
          if (plak && e.currentTarget.parentElement?.contains(e.relatedTarget)) return;
          setPlak(null);
          submit(e.currentTarget);
        }}
      />
      {heeftChips && (
        <span className="mb-add-chips">
          <span className="mb-add-spiegel" aria-hidden>{text}</span>
          <span className="mb-add-rij"><Chips invoer={invoer} vandaag={dag} naKlik={() => veld.current?.focus()} /></span>
        </span>
      )}
      {leest && <ChipsGelezen invoer={invoer} vandaag={dag} />}
      {plak && (
        <span ref={inBeeld} className="mb-similar mb-plak" id={`${boxId}-plak`} role="group" aria-label={t(subitems ? "bordInvoer.subRegels" : "bordInvoer.regels", { n: regels.length })}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setPlak(null);
            veld.current?.focus();
          }}
          onBlur={(e) => !e.currentTarget.parentElement?.contains(e.relatedTarget) && setPlak(null)}>
          <span className="mb-similar-head"><ListPlus aria-hidden /> {t(subitems ? "bordInvoer.subRegels" : "bordInvoer.regels", { n: regels.length })}</span>
          <span className="mb-plak-namen muted">{regels.slice(0, 3).join(" · ")}{regels.length > 3 ? " …" : ""}</span>
          {plak.kolommen && <span className="muted mb-similar-tip">{t("bordInvoer.regelsKolommen")}</span>}
          {plak.regels.length > MAX_REGELS && <span className="muted mb-similar-tip">{t("bordInvoer.regelsMeer", { n: MAX_REGELS })}</span>}
          <span className="mb-plak-knoppen">
            <button type="button" className="btn primary small" onMouseDown={(e) => e.preventDefault()} onClick={maakRegels}>{t(subitems ? "bordInvoer.subRegelsMaken" : "bordInvoer.regelsMaken", { n: regels.length })}</button>
            <button type="button" className="btn small" onMouseDown={(e) => e.preventDefault()} onClick={alsEenRegel}>{t("bordInvoer.regelsEen")}</button>
            <button type="button" className="btn ghost small" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPlak(null); veld.current?.focus(); }}>{t("updates.annuleren")}</button>
          </span>
        </span>
      )}
      {!plak && matches.length > 0 && (
        <span className="mb-similar" id={boxId} role="status">
          <span className="mb-similar-head"><CopyCheck aria-hidden /> {matches.length === 1 ? t("dubbel.eenLijktOp") : t("dubbel.lijkenOp", { n: matches.length })}</span>
          {matches.map((m) => (
            <button
              key={m.id}
              type="button"
              className="mb-similar-item"
              // Niet de focus pakken: anders voegt het verlaten van het veld het item alsnog toe.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                leeg();
                openItem(m.id);
              }}
            >
              <b>{m.title}</b>
              {m.hint && <span className="muted">{m.hint}</span>}
            </button>
          ))}
          <span className="muted mb-similar-tip">{t("dubbel.tip")}</span>
        </span>
      )}
    </span>
  );
}
