"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { CalendarClock, Clock, Flag, Kanban, Repeat, Sun, Tag, UserRound, X } from "lucide-react";
import { nogWeg, parseLine, type Opties, type Plek, type Regel, type Soort, type Stuk, type Weg } from "@/lib/invoer-model";
import { chipTekst, dagTekst, wordtTekst } from "@/lib/invoer-tekst";
import { amsterdam } from "@/lib/datum";
import { t } from "@/lib/teksten";

/**
 * De invoerregel met chips (bouwsteen F5, docs/ux-visie.md 2.1 en 3.1): je typt gewone taal, en wat herkend is staat er
 * als chip bij, met één zin "Wordt: …". Een klik op een chip, of Backspace er direct achter, maakt er weer tekst van,
 * alleen voor deze regel. Zonder herkenning is er niets te zien. De chips liggen over wat eronder staat, dus niets
 * verspringt.
 *
 * - `useInvoer`: alleen de ontleding met wat je weer tekst maakte (voor een eigen veld, zoals Snel vastleggen en Ctrl+K).
 * - `useInvoerveld`: daarbij Enter, leegmaken en terugzetten voor een gewoon invoerveld.
 * - `<Invoerregel>`: het veld met de chips eronder, om in een bestaande regel te zetten (die is `position: relative`).
 *
 * Het veld is nooit alleen-lezen en wordt na Enter meteen leeg; de waarde komt uit het veld zelf en niet uit React, zodat
 * snel typen en een paar keer Enter nooit tekst kost.
 */

type Stand = { tekst: string; weg: Weg[]; plekWeg: boolean };
const LEEG: Stand = { tekst: "", weg: [], plekWeg: false };

export interface Invoer {
  regel: Regel;
  /** De tekst zoals hij in het veld staat. */
  tekst: string;
  /** Er staat iets anders dan spaties. */
  heeftTekst: boolean;
  /** Je haalde de standaard van de plek weg ("Mijn dag"). */
  plekWeg: boolean;
  typ: (tekst: string) => void;
  /** Een chip weer tekst maken. */
  maakTekst: (stuk: Stuk) => void;
  haalPlekWeg: () => void;
  /** Backspace direct achter een herkenning (of aan het begin: de plek). `tekst`: het deel dat ontleed wordt. Geeft true als hij is afgehandeld. */
  backspace: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, tekst?: string) => boolean;
  /** De regel lezen zoals hij nu is, en de stand leegmaken. */
  neem: (tekst: string) => { regel: Regel; stand: Stand };
  zet: (stand: Stand) => void;
  /** De stukken die je weer tekst maakte. */
  weg: Weg[];
}

/** Wat de regel leest; een functie als dat van de tekst zelf afhangt (Eén regel: een bord leest andere dingen). */
export type LeesOpties = Opties | ((tekst: string, weg: Weg[]) => Opties);

export function useInvoer(plek: Plek, opties: LeesOpties = {}): Invoer {
  const [stand, setStand] = useState(LEEG);
  const nu = useRef(LEEG);
  const zet = useCallback((s: Stand) => {
    nu.current = s;
    setStand(s);
  }, []);
  const lees = (s: Stand) =>
    parseLine(s.tekst.trimEnd(), { nu: amsterdam(Date.now()).time, ...plek, ...(s.plekWeg ? { dag: null, mijnDag: false } : {}) }, { ...(typeof opties === "function" ? opties(s.tekst.trimEnd(), s.weg) : opties), weg: s.weg });
  return {
    regel: lees(stand),
    tekst: stand.tekst,
    heeftTekst: Boolean(stand.tekst.trim()),
    plekWeg: stand.plekWeg,
    weg: stand.weg,
    typ: (tekst) => zet({ ...nu.current, tekst, weg: nogWeg(tekst, nu.current.weg) }),
    maakTekst: (stuk) => zet({ ...nu.current, weg: [...nu.current.weg, { tekst: stuk.tekst }] }),
    haalPlekWeg: () => zet({ ...nu.current, plekWeg: true }),
    backspace: (e, tekst = e.currentTarget.value) => {
      const el = e.currentTarget;
      // Ingehouden wist gewoon door: dan ben je aan het weghalen, niet aan het kiezen.
      if (e.key !== "Backspace" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing || el.selectionStart !== el.selectionEnd) return false;
      const plaats = el.selectionStart;
      if (plaats === 0 && (plek.mijnDag || plek.dag) && !nu.current.plekWeg) {
        e.preventDefault();
        zet({ ...nu.current, plekWeg: true });
        return true;
      }
      const stuk = lees({ ...nu.current, tekst }).stukken.find((s) => s.eind === plaats);
      if (!stuk) return false;
      e.preventDefault();
      zet({ ...nu.current, tekst, weg: [...nu.current.weg, { tekst: stuk.tekst }] });
      return true;
    },
    neem: (tekst) => {
      const s = { ...nu.current, tekst, weg: nogWeg(tekst, nu.current.weg) };
      const regel = lees(s);
      zet(LEEG);
      return { regel, stand: s };
    },
    zet,
  };
}

/** Wat je met een ingestuurde regel kunt als bewaren mislukt. */
export interface Terug {
  /** De tekst weer in het veld zetten, met zijn chips. Geeft false als je intussen iets nieuws typte (of het veld weg is). */
  herstel: () => boolean;
  /** Bij "Opnieuw": staat de teruggezette tekst er nog, dan weg ermee (anders bewaar je hem twee keer). */
  haalWeg: () => void;
  /** Precies zoals je het typte. */
  tekst: string;
}

export function useInvoerveld({ plek, opties, onSubmit, inputRef, mag, onToets }: {
  plek: Plek;
  opties?: LeesOpties;
  onSubmit: (regel: Regel, terug: Terug) => void;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Mag Enter bewaren? Zo niet, dan blijft de tekst staan (Eén regel: er mist nog een bord). */
  mag?: () => boolean;
  /** Toetsen vóór die van het veld zelf, zoals de pijltjes in een keuzelijst. Geeft true als hij is afgehandeld. */
  onToets?: (e: React.KeyboardEvent<HTMLInputElement>) => boolean;
}) {
  const invoer = useInvoer(plek, opties);
  const eigen = useRef<HTMLInputElement | null>(null);
  const { typ } = invoer;
  const ref = useCallback((el: HTMLInputElement | null) => {
    eigen.current = el;
    if (typeof inputRef === "function") inputRef(el);
    else if (inputRef) inputRef.current = el;
  }, [inputRef]);
  // Tekst die er al stond toen React erbij kwam (snel getypt tijdens het laden).
  useLayoutEffect(() => {
    if (eigen.current?.value.trim()) typ(eigen.current.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen bij het begin
  }, []);
  const verstuur = () => {
    const el = eigen.current;
    if (!el || !el.value.trim() || (mag && !mag())) return false;
    const { regel, stand } = invoer.neem(el.value);
    el.value = "";
    onSubmit(regel, {
      tekst: stand.tekst.trim(),
      herstel: () => {
        const veld = eigen.current;
        if (!veld?.isConnected || veld.value.trim()) return false;
        veld.value = stand.tekst;
        invoer.zet(stand);
        return true;
      },
      haalWeg: () => {
        const veld = eigen.current;
        if (!veld || veld.value !== stand.tekst) return;
        veld.value = "";
        invoer.zet(LEEG);
      },
    });
    return true;
  };
  return {
    invoer,
    verstuur,
    /** Het veld leegmaken zonder te bewaren (Escape). */
    wis: () => {
      if (eigen.current) eigen.current.value = "";
      invoer.zet(LEEG);
    },
    focus: () => eigen.current?.focus(),
    /** Het veld zelf, voor de plek van de cursor. */
    el: () => eigen.current,
    /** Tekst in het veld zetten met de cursor op een plek (een keuze uit de lijst bij # en @). */
    zetTekst: (tekst: string, cursor: number) => {
      const veld = eigen.current;
      if (!veld) return;
      veld.value = tekst;
      veld.focus();
      veld.setSelectionRange(cursor, cursor);
      invoer.typ(tekst);
    },
    veld: {
      ref,
      autoComplete: "off",
      "data-1p-ignore": true,
      "data-lpignore": "true",
      "data-bwignore": true,
      "data-form-type": "other",
      onInput: (e: React.FormEvent<HTMLInputElement>) => invoer.typ(e.currentTarget.value),
      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (onToets?.(e) || invoer.backspace(e)) return;
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          verstuur();
        }
      },
    },
  };
}

const ICOON: Record<Soort, typeof Clock> = { dag: CalendarClock, tijd: Clock, herhaling: Repeat, prioriteit: Flag, label: Tag, persoon: UserRound, bord: Kanban };

/** De chips zelf; elk een knop die er weer tekst van maakt. */
export function Chips({ invoer, vandaag, naKlik, fout }: { invoer: Invoer; vandaag: string; naKlik?: () => void; /** Personen die er niet bij kunnen: hun chip is oranje. */ fout?: string[] }) {
  return (
    <>
      {invoer.regel.stukken.map((s) => {
        const Icoon = ICOON[s.soort];
        const tekst = chipTekst(s, vandaag);
        return (
          <button key={`${s.soort}-${s.begin}`} type="button" className={`chip ${s.soort === "persoon" && s.id && fout?.includes(s.id) ? "c-orange" : "c-blue"} invoer-chip`} title={t("chips.weerTekst")} aria-label={t("chips.weerTekstVan", { wat: tekst })}
            // De cursor blijft in het veld; op een bord zou het verlaten van het veld het item al toevoegen.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              invoer.maakTekst(s);
              naKlik?.();
            }}>
            <Icoon aria-hidden /> {tekst} <X aria-hidden />
          </button>
        );
      })}
    </>
  );
}

/** Voor schermlezers: alleen wat er herkend is, zodat niet elke letter wordt voorgelezen. */
export function ChipsGelezen({ invoer, vandaag }: { invoer: Invoer; vandaag: string }) {
  const wat = invoer.regel.stukken.map((s) => chipTekst(s, vandaag)).join(", ");
  return <span className="sr-only" role="status">{wat ? t("chips.herkend", { wat }) : ""}</span>;
}

/** De chips en "Wordt: …", zwevend onder de regel. */
export function ChipsOnder({ invoer, vandaag, id, naKlik }: { invoer: Invoer; vandaag: string; id?: string; naKlik?: () => void }) {
  return (
    <>
      {invoer.regel.stukken.length > 0 && (
        <span className="invoer-onder" onMouseDown={(e) => e.preventDefault()}>
          <Chips invoer={invoer} vandaag={vandaag} naKlik={naKlik} />
          <span className="invoer-wordt" id={id}>{wordtTekst(invoer.regel, vandaag)}</span>
        </span>
      )}
      <ChipsGelezen invoer={invoer} vandaag={vandaag} />
    </>
  );
}

/**
 * De standaard van de plek als grijze chip voor in de regel: "Mijn dag" of de dag van het vak. Typ je zelf een dag, dan
 * telt hij niet en staat hij er licht bij; zo blijft je tekst op zijn plek.
 */
export function PlekChip({ invoer, plek, naKlik, uit: elders }: { invoer: Invoer; plek: Plek; naKlik?: () => void; uit?: boolean }) {
  if (invoer.plekWeg || (!plek.mijnDag && !plek.dag)) return null;
  const uit = elders || invoer.regel.stukken.some((s) => s.soort === "dag" || s.soort === "herhaling") || (Boolean(plek.mijnDag) && invoer.regel.tijd !== null);
  const naam = plek.dag ? dagTekst(plek.dag, plek.vandaag) : t("invoer.chipMijnDag");
  return (
    <button type="button" className={"chip c-gray mw-add-chip" + (uit ? " is-uit" : "")} disabled={uit}
      title={t(plek.dag ? "chips.plekUitleg" : "invoer.chipUitleg")} aria-label={`${naam}: ${t("invoer.chipTerug")}`}
      onClick={() => {
        invoer.haalPlekWeg();
        naKlik?.();
      }}>
      {plek.dag ? <CalendarClock aria-hidden /> : <Sun aria-hidden />} {naam} <X aria-hidden />
    </button>
  );
}

type VeldProps = Omit<React.ComponentPropsWithoutRef<"input">, "onSubmit" | "onInput" | "value" | "defaultValue">;

/** Een gewoon tekstveld met de chips eronder. `onKeyDown` komt na de toetsen van het veld zelf (Backspace, Enter). */
export function Invoerregel({ plek, opties, onSubmit, inputRef, onKeyDown, ...rest }: VeldProps & {
  plek: Plek;
  opties?: Opties;
  onSubmit: (regel: Regel, terug: Terug) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const id = useId();
  const { invoer, veld, focus } = useInvoerveld({ plek, opties, onSubmit, inputRef });
  return (
    <>
      <input
        {...rest}
        {...veld}
        aria-describedby={invoer.regel.stukken.length ? id : rest["aria-describedby"]}
        onKeyDown={(e) => {
          veld.onKeyDown(e);
          if (!e.defaultPrevented) onKeyDown?.(e);
        }}
      />
      <ChipsOnder invoer={invoer} vandaag={plek.vandaag} id={id} naKlik={focus} />
    </>
  );
}
