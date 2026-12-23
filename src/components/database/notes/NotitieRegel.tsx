"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Hash, Kanban, Plus, Tag, UserRound } from "lucide-react";
import { boardPeopleAction, maakRegelItemAction, undoQuickAddMyWork } from "@/app/actions";
import { itemOpdracht, useRegelBron } from "@/components/EenRegel";
import { Chips, ChipsGelezen, useInvoerveld, type Terug } from "@/components/Invoerregel";
import { openItem } from "@/components/ItemPanel";
import { useLab } from "@/components/Labs";
import { showToast } from "@/components/Toast";
import { offerUndo } from "@/components/UndoLayer";
import { vandaag } from "@/lib/datum";
import { bestemming, bordVan, metKeuze, metTeken, tokenBij, type RegelBord, type Toegang } from "@/lib/een-regel-model";
import type { Regel } from "@/lib/invoer-model";
import { wordtTekst } from "@/lib/invoer-tekst";
import { notitieKeuzes, notitieRegelOpties, type BekendLabel, type NotitieKeuze } from "@/lib/notitie-regel";
import { recentBoards } from "@/lib/recent-boards";
import { t } from "@/lib/teksten";
import { QuickAdd, useSnelBewaren } from "../notes-parts";

type Props = React.ComponentProps<typeof QuickAdd> & {
  /** Je labels. Null: hier geen keuze tussen borden en labels (de lijst van een collega, of een notitieblok op een pagina). */
  labels: BekendLabel[] | null;
};

/** Snel toevoegen in Notities. Met de Labs-flag een-regel kies je met # een label of een bord (besluit 44). */
export function NotitieInvoer({ labels, ...rest }: Props) {
  const aan = useLab("een-regel");
  return aan && labels ? <MetBord labels={labels} {...rest} /> : <QuickAdd {...rest} />;
}

/**
 * Dezelfde invoer als `QuickAdd`, met een keuzelijst bij `#`: eerst Borden, dan Labels. Kies je een bord, dan staat er
 * vóór Enter in een gewone zin waar het item komt; een onbekend #woord blijft een label. Met de muis: de knop Op een bord.
 */
function MetBord({ labels, onSubmit, placeholder, inputRef, hidden, shortcut, opties = {} }: Omit<Props, "labels"> & { labels: BekendLabel[] }) {
  const id = useId();
  const dag = vandaag();
  const stand = useRegelBron(true);
  const { bron } = stand;
  const { box, bewaar, typte } = useSnelBewaren(onSubmit);
  // Het bord dat je in de lijst koos; dat gaat voor een label met dezelfde naam.
  const [gekozen, setGekozen] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [actief, setActief] = useState(0);
  // Pas als je met de pijltjes koos, kiest Enter uit de lijst. Anders bewaart Enter gewoon: #woord is dan een label.
  const [koos, setKoos] = useState(false);
  const [dicht, setDicht] = useState<number | null>(null);
  const [toegang, setToegang] = useState<Toegang>(() => new Map());
  const toets = useRef<(e: React.KeyboardEvent<HTMLInputElement>) => boolean>(() => false);
  const mag = useRef<() => boolean>(() => true);

  const v = useInvoerveld({
    plek: { vandaag: dag },
    opties: notitieRegelOpties(bron, labels, gekozen, opties),
    inputRef,
    mag: () => mag.current(),
    onToets: (e) => toets.current(e),
    onSubmit: (regel, terug) => {
      if (hidden) return;
      const bord = bordVan(regel, bron);
      setGekozen(null);
      if (bord) void maakItem(regel, bord, terug);
      else bewaar(regel, terug);
    },
  });
  const { invoer, veld, focus } = v;
  const { regel, tekst, weg } = invoer;
  const bord = bordVan(regel, bron);

  // Wie bij het bord kan: pas als er iemand genoemd wordt of de lijst met collega's nodig is.
  const vraagToegang = bord && !toegang.has(bord.id) && /(^|\s)@/.test(tekst) ? bord.id : null;
  useEffect(() => {
    if (!vraagToegang) return;
    let bezig = true;
    boardPeopleAction(vraagToegang).then((p) => bezig && setToegang((m) => new Map(m).set(vraagToegang, new Set(p.map((x) => x.id)))), () => {});
    return () => { bezig = false; };
  }, [vraagToegang]);

  const token = useMemo(() => (bron && cursor <= tekst.length ? tokenBij(tekst, cursor, regel.stukken, weg) : null), [bron, tekst, cursor, regel, weg]);
  const alBord = regel.stukken.some((s) => s.soort === "bord" && s.begin !== token?.begin);
  const groepen = bron && token && token.begin !== dicht
    ? notitieKeuzes(token, bron, labels, { metLabels: Boolean(opties.labels), heeftBord: alBord, recent: recentBoards().map((b) => b.id), erbij: bord ? toegang.get(bord.id) : null })
    : [];
  const rijen = groepen.flatMap((g) => g.rijen);
  const open = rijen.length > 0 && !hidden;
  const nu = Math.min(actief, rijen.length - 1);
  const wat = bron && bord ? bestemming(regel, bron, dag, toegang) : null;
  const hier = token && regel.stukken.find((s) => s.begin === token.begin);

  const volg = () => {
    const el = v.el();
    if (!el) return;
    const plek = el.selectionStart ?? el.value.length;
    if (plek !== cursor) {
      setActief(0);
      setKoos(false);
    }
    setCursor(plek);
    if (gekozen && !el.value.includes("#")) setGekozen(null);
    if (dicht !== null && token && token.begin !== dicht) setDicht(null);
  };
  const zet = (nieuw: { tekst: string; cursor: number }) => {
    v.zetTekst(nieuw.tekst, nieuw.cursor);
    setCursor(nieuw.cursor);
    setActief(0);
    setKoos(false);
    setDicht(null);
  };
  const kies = (k: NotitieKeuze) => {
    if (!token) return;
    if (k.soort === "bord") setGekozen(k.id);
    // Een label komt net zo in de tekst als een bord: # met de naam, en een spatie om door te typen.
    zet(metKeuze(tekst, token, k.soort === "label" ? { soort: "bord", id: k.id, naam: k.naam } : k));
  };
  const opBord = () => {
    const oud = regel.stukken.find((s) => s.soort === "bord");
    setGekozen(null);
    zet(metTeken(oud ? tekst.slice(0, oud.begin) + tekst.slice(oud.eind) : tekst, "#"));
  };

  mag.current = () => !wat || wat.mist === null;
  toets.current = (e) => {
    if (!open || e.nativeEvent.isComposing) return false;
    const stap = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? rijen.length - 1 : 0;
    if (stap) {
      setActief((nu + stap) % rijen.length);
      setKoos(true);
    } else if (e.key === "Escape") setDicht(token!.begin);
    else if (e.key === "Tab" && !e.shiftKey) kies(rijen[nu]!);
    // Alleen "#" of een half getypte naam van een collega: daar valt nog niets te bewaren, dus dan kiest Enter wel.
    else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && (koos || !hier)) kies(rijen[nu]!);
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };

  const maakItem = async (r: Regel, op: RegelBord, terug: Terug) => {
    const uit = await maakRegelItemAction(itemOpdracht(r, op)).catch(() => null);
    if (!uit?.ok) {
      if (terug.herstel()) setGekozen(op.id);
      return void showToast(uit?.error ? `${t("invoer.nietOpgeslagen")}: ${uit.error}` : t("invoer.nietOpgeslagen"), {
        error: true,
        actions: [{ label: t("invoer.opnieuw"), run: () => { terug.haalWeg(); void maakItem(r, op, terug); } }],
      });
    }
    offerUndo(t("eenRegel.gemaakt", { bord: uit.boardTitle }), {
      label: t("eenRegel.weggehaald", { titel: uit.title }),
      run: async () => {
        const weggehaald = await undoQuickAddMyWork(uit.id);
        if (!weggehaald.ok) throw new Error(weggehaald.error);
        return { restored: 1, skipped: 0 };
      },
    }, { actions: [{ label: t("invoer.openen"), run: () => openItem(uit.id) }] });
  };

  const zin = wat?.zin ?? wordtTekst(regel, dag);
  const fout = wat?.mist === "toegang" || wat?.mist === "kolom";
  let teller = -1;
  return (
    <div className="tt-add" hidden={hidden} ref={box} onInput={typte}>
      <Plus aria-hidden className="tt-add-icon" />
      <input
        {...veld}
        className="tt-input"
        disabled={hidden}
        placeholder={placeholder}
        enterKeyHint="done"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? `${id}-lijst` : undefined}
        aria-activedescendant={open ? `${id}-${nu}` : undefined}
        aria-describedby={zin ? `${id}-zin` : undefined}
        aria-keyshortcuts={shortcut ? "T" : undefined}
        aria-label={t("notities.invoer", { actie: placeholder })}
        onFocus={stand.laad}
        onPointerDown={typte}
        onSelect={volg}
        onKeyUp={volg}
        onClick={volg}
        onKeyDown={(e) => {
          veld.onKeyDown(e);
          if (e.defaultPrevented || e.key !== "Escape") return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
      />
      {shortcut && <kbd aria-hidden>T</kbd>}
      {open ? (
        <div className="er-lijst" onMouseDown={(e) => e.preventDefault()}>
          <div role="listbox" id={`${id}-lijst`} aria-label={groepen.map((g) => t(`notitieRegel.${g.kop}`)).join(", ")}>
            {groepen.map((g) => (
              <div key={g.kop} role="group" aria-label={t(`notitieRegel.${g.kop}`)}>
                <div className="palette-group" aria-hidden>{t(`notitieRegel.${g.kop}`)}</div>
                {g.rijen.map((k) => {
                  const i = ++teller;
                  const hint = k.soort === "label" ? (k.nieuw ? t("notitieRegel.nieuwLabel") : undefined) : k.hint;
                  return (
                    <div key={k.id} role="option" id={`${id}-${i}`} aria-selected={i === nu} className="palette-item" onMouseMove={() => i !== nu && setActief(i)} onClick={() => kies(k)}>
                      {k.soort === "label" ? (k.kleur ? <span className={`tt-dot c-${k.kleur}`} aria-hidden /> : <Tag aria-hidden />) : k.soort === "bord" ? <Kanban aria-hidden /> : <UserRound aria-hidden />}
                      <span className="grow">{k.soort === "label" ? `#${k.naam}` : k.naam}</span>
                      {hint && <span className="muted hint">{hint}</span>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {!koos && hier?.soort === "label" && <p className="muted pop-note small nr-toetsen">{t("notitieRegel.toetsen", { woord: hier.label! })}</p>}
        </div>
      ) : invoer.heeftTekst && !hidden ? (
        <div className="invoer-onder er-balk" onMouseDown={(e) => e.preventDefault()}>
          <Chips invoer={invoer} vandaag={dag} naKlik={focus} />
          {zin && <span id={`${id}-zin`} className={"er-zin" + (fout ? " is-fout" : "")} role={fout ? "status" : undefined}>{zin}</span>}
          <button type="button" className="chip c-gray er-knop" onClick={opBord}><Hash aria-hidden /> {t(bord ? "eenRegel.anderBord" : "eenRegel.opBord")}</button>
        </div>
      ) : null}
      <ChipsGelezen invoer={invoer} vandaag={dag} />
    </div>
  );
}
