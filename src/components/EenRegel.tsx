"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AtSign, Hash, Kanban, UserRound } from "lucide-react";
import { boardPeopleAction, bordenMetAction, regelBronAction } from "@/app/actions";
import { bestemming, bordVan, eenRegelOpties, isEenRegel, keuzes, metKeuze, metTeken, tokenBij, type Bestemming, type Keuze, type RegelBord, type RegelBron, type Toegang } from "@/lib/een-regel-model";
import type { Opties } from "@/lib/invoer-model";
import { recentBoards } from "@/lib/recent-boards";
import { t } from "@/lib/teksten";
import { Chips, ChipsGelezen, type Invoer, type LeesOpties } from "./Invoerregel";
import { showToast } from "./Toast";

/**
 * Eén regel, juiste plek (vlaggenschip 3, docs/ux-visie.md 4.3; Labs-flag een-regel): in Mijn werk, Ctrl+K en Snel
 * vastleggen kies je met `#` een bord en met `@` een collega. Vóór Enter staat er in een gewone zin waar het komt.
 *
 * Met de muis kan alles ook: de knoppen "Op een bord" en "Voor een collega" zetten het teken voor je neer.
 */

// Eén keer per paar minuten ophalen is genoeg; alle ingangen op het scherm delen dit.
const VERS = 2 * 60 * 1000;
let bewaard: { op: number; bron: RegelBron } | null = null;
let onderweg: Promise<RegelBron> | null = null;
function haalBron(): Promise<RegelBron> {
  onderweg ??= regelBronAction().then((bron) => {
    bewaard = { op: Date.now(), bron };
    return bron;
  }).finally(() => { onderweg = null; });
  return onderweg;
}

export interface RegelBronStand {
  aan: boolean;
  bron: RegelBron | null;
  /** Ophalen zodra iemand het veld gebruikt; niet eerder. */
  laad: () => void;
  opties: (basis?: Opties) => LeesOpties;
  kies: (id: string) => void;
}

export function useRegelBron(aan: boolean): RegelBronStand {
  const [bron, setBron] = useState<RegelBron | null>(null);
  const [voorkeur, kies] = useState<string | null>(null);
  const laad = useCallback(() => {
    if (!aan) return;
    if (bewaard) setBron(bewaard.bron);
    if (bewaard && Date.now() - bewaard.op < VERS) return;
    haalBron().then(setBron, () => { if (!bewaard) showToast(t("eenRegel.bronFout"), { error: true }); });
  }, [aan]);
  const b = aan ? bron : null;
  return { aan, bron: b, laad, kies, opties: (basis = {}) => (b ? eenRegelOpties(b, voorkeur, basis) : basis) };
}

type Veld = HTMLInputElement | HTMLTextAreaElement;

export function useEenRegel({ stand, invoer, vandaag, el, zetTekst }: {
  stand: RegelBronStand;
  invoer: Invoer;
  vandaag: string;
  el: () => Veld | null;
  zetTekst: (tekst: string, cursor: number) => void;
}) {
  const { bron } = stand;
  const id = useId();
  const [cursor, setCursor] = useState(0);
  const [actief, setActief] = useState(0);
  // Met Escape dicht: tot je bij een ander # of @ bent.
  const [dicht, setDicht] = useState<number | null>(null);
  const [toegang, setToegang] = useState<Toegang>(() => new Map());
  const [borden, setBorden] = useState<ReadonlyMap<string, ReadonlySet<string>>>(() => new Map());
  const bezig = useRef(new Set<string>());

  const { regel, tekst } = invoer;
  const bord = bordVan(regel, bron);
  const ander = regel.personen.filter((p) => p !== bron?.ik);
  const wie = ander[0] ?? null;

  // Wie bij het gekozen bord kan, en bij welke borden de genoemde collega kan: pas als het ertoe doet.
  useEffect(() => {
    if (!bord || toegang.has(bord.id) || bezig.current.has(bord.id)) return;
    bezig.current.add(bord.id);
    boardPeopleAction(bord.id).then((p) => setToegang((m) => new Map(m).set(bord.id, new Set(p.map((x) => x.id)))), () => {}).finally(() => bezig.current.delete(bord.id));
  }, [bord, toegang]);
  useEffect(() => {
    if (!bron || !wie || borden.has(wie) || bezig.current.has(wie)) return;
    bezig.current.add(wie);
    bordenMetAction(wie, bron.borden.map((b) => b.id)).then((ids) => setBorden((m) => new Map(m).set(wie, new Set(ids))), () => {}).finally(() => bezig.current.delete(wie));
  }, [bron, wie, borden]);

  const token = useMemo(() => (bron && cursor <= tekst.length ? tokenBij(tekst, cursor, regel.stukken, invoer.weg) : null), [bron, tekst, cursor, regel, invoer.weg]);
  const met = wie && bron && borden.has(wie) ? { ids: borden.get(wie)!, naam: bron.personen.find((p) => p.id === wie)?.name ?? "" } : null;
  const lijst = bron && token && token.begin !== dicht ? keuzes(token, bron, { recent: recentBoards().map((b) => b.id), met, erbij: bord ? toegang.get(bord.id) : null }) : [];
  const open = lijst.length > 0;
  const keuze = lijst[Math.min(actief, lijst.length - 1)];
  const wat: Bestemming | null = bron && invoer.heeftTekst ? bestemming(regel, bron, vandaag, toegang) : null;

  const volg = () => {
    const veld = el();
    if (!veld) return;
    const plek = veld.selectionStart ?? veld.value.length;
    if (plek !== cursor) setActief(0);
    setCursor(plek);
    if (token && token.begin !== dicht && dicht !== null) setDicht(null);
  };
  const zet = (nieuw: { tekst: string; cursor: number }) => {
    zetTekst(nieuw.tekst, nieuw.cursor);
    setCursor(nieuw.cursor);
    setActief(0);
    setDicht(null);
  };
  const kies = (k: Keuze) => {
    if (!token) return;
    if (k.soort === "bord") stand.kies(k.id);
    zet(metKeuze(tekst, token, k));
  };
  /** Een # of @ neerzetten; staat er al een bord en wil je een ander, dan gaat het oude eruit. */
  const zetTeken = (teken: "#" | "@") => {
    const oud = teken === "#" ? regel.stukken.find((s) => s.soort === "bord") : undefined;
    zet(metTeken(oud ? tekst.slice(0, oud.begin) + tekst.slice(oud.eind) : tekst, teken));
  };

  return {
    id, bron, bord, regel, open,
    /** Staat de cursor in een stuk dat al een chip is ("@Nikki")? Dan bewaart Enter gewoon. */
    klaar: Boolean(token && alKlaar(regel, token.begin)),
 lijst, keuze, kies, setActief, zetTeken, token, wat,
    /** Waar de cursor staat. Niet alleen onSelect: dat mist een veld dat al de cursor had toen de pagina laadde. */
    volg: { onSelect: volg, onKeyUp: volg, onClick: volg },
    /** De borden waar de genoemde collega bij kan, voor "Op welk bord?". */
    voorstel: wat?.mist === "bord" && bron ? keuzes({ soort: "bord", begin: 0, eind: 0, zoek: "" }, bron, { recent: recentBoards().map((b) => b.id), met, max: 3 }).filter((k) => !met || met.ids.has(k.id)) : [],
    zetBord: (k: Keuze) => {
      stand.kies(k.id);
      const begin = metTeken(tekst, "#");
      zet({ tekst: `${begin.tekst}${k.naam} `, cursor: begin.cursor + k.naam.length + 1 });
    },
    /** Mag Enter bewaren? Mist er een bord, dan opent de keuze meteen. */
    mag: () => {
      if (!wat || wat.mist === null) return true;
      if (wat.mist === "bord") zetTeken("#");
      return false;
    },
    /** Pijltjes, Tab, Enter en Escape in de keuzelijst. */
    onToets: (e: React.KeyboardEvent<Veld>): boolean => {
      if (!open || e.nativeEvent.isComposing) return false;
      const n = lijst.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") setActief((a) => (Math.min(a, n - 1) + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
      else if (e.key === "Escape") setDicht(token!.begin);
      else if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !alKlaar(regel, token!.begin))) kies(keuze!);
      else return false;
      e.preventDefault();
      e.stopPropagation();
      return true;
    },
    aria: {
      role: "combobox" as const,
      "aria-autocomplete": "list" as const,
      "aria-expanded": open,
      "aria-controls": open ? `${id}-lijst` : undefined,
      "aria-activedescendant": open && keuze ? `${id}-${keuze.id}` : undefined,
      "aria-describedby": wat && isEenRegel(regel) ? `${id}-zin` : undefined,
    },
  };
}

/** Is het stuk waar je in typt al een chip ("@Nikki")? Dan bewaart Enter gewoon. */
const alKlaar = (regel: { stukken: { begin: number }[] }, begin: number) => regel.stukken.some((s) => s.begin === begin);

export type EenRegelStand = ReturnType<typeof useEenRegel>;

/** De keuzelijst bij # en @, onder het veld. */
export function EenRegelLijst({ er }: { er: EenRegelStand }) {
  if (!er.open) return null;
  const Icoon = er.token!.soort === "bord" ? Kanban : UserRound;
  return (
    <div className="er-lijst" onMouseDown={(e) => e.preventDefault()}>
      <div className="palette-group" aria-hidden>{t(er.token!.soort === "bord" ? "eenRegel.borden" : "eenRegel.collegas")}</div>
      <ul role="listbox" id={`${er.id}-lijst`} aria-label={t(er.token!.soort === "bord" ? "eenRegel.borden" : "eenRegel.collegas")}>
        {er.lijst.map((k, i) => (
          <li key={k.id} role="option" id={`${er.id}-${k.id}`} aria-selected={k === er.keuze} className="palette-item" onMouseMove={() => er.setActief(i)} onClick={() => er.kies(k)}>
            <Icoon aria-hidden />
            <span className="grow">{k.naam}</span>
            {k.hint && <span className="muted hint">{k.hint}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * De balk onder het veld: de chips, één zin met waar het komt, en de knoppen voor een bord en een collega. Alleen als er
 * iets in het veld staat; hij zweeft, dus niets verspringt.
 */
export function EenRegelBalk({ er, invoer, vandaag, naKlik, zwevend = true, zin }: { er: EenRegelStand; invoer: Invoer; vandaag: string; naKlik: () => void; zwevend?: boolean; /** Een andere zin, zonder chips: Snel vastleggen met een gewone notitie. */ zin?: string }) {
  const { wat, bord } = er;
  if (er.open || !wat) return <ChipsGelezen invoer={invoer} vandaag={vandaag} />;
  const fout = wat.mist === "toegang" || wat.mist === "kolom";
  return (
    <div className={zwevend ? "invoer-onder er-balk" : "er-balk"} onMouseDown={(e) => e.preventDefault()}>
      {!zin && <Chips invoer={invoer} vandaag={vandaag} naKlik={naKlik} />}
      <span id={`${er.id}-zin`} className={"er-zin" + (fout ? " is-fout" : "")} role={fout || wat.mist === "bord" ? "status" : undefined}>{zin ?? wat.zin}</span>
      <span className="er-knoppen">
        {er.voorstel.map((k) => (
          <button key={k.id} type="button" className="chip c-gray er-knop" onClick={() => er.zetBord(k)}><Kanban aria-hidden /> {k.naam}</button>
        ))}
        <button type="button" className="chip c-gray er-knop" onClick={() => er.zetTeken("#")}><Hash aria-hidden /> {t(bord || er.voorstel.length ? "eenRegel.anderBord" : "eenRegel.opBord")}</button>
        {wat.mist !== "bord" && <button type="button" className="chip c-gray er-knop" onClick={() => er.zetTeken("@")}><AtSign aria-hidden /> {t("eenRegel.voorCollega")}</button>}
      </span>
      <ChipsGelezen invoer={invoer} vandaag={vandaag} />
    </div>
  );
}

/** Wat er naar de server gaat voor een item. */
export const itemOpdracht = (regel: Invoer["regel"], bord: RegelBord) => ({ boardId: bord.id, title: regel.titel, deadline: regel.deadline, people: regel.personen });
