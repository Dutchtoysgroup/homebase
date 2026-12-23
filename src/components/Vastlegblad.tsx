"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Kanban, ListChecks, MessageSquare, NotebookText, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { addCommentAction, addDatabaseRow, boardPeopleAction, deleteCommentAction, deleteDatabaseRow, maakRegelItemAction, quickAddMyWork, quickAddNoteAction, undoQuickAddMyWork, voegToeAanLijstAction } from "@/app/actions";
import { announceRowsChanged } from "@/components/database/useDatabase";
import { bladOpties, bladPlekken, bladWaarden, plekNaam, plekSleutel, type BladPlek } from "@/lib/blad-model";
import { COMMENTS_CHANGED } from "@/lib/comment-events";
import { amsterdam } from "@/lib/datum";
import { bordVan } from "@/lib/een-regel-model";
import { parseLine, type Persoon, type Plek, type Regel } from "@/lib/invoer-model";
import { opdrachtVan, waarTekst, wordtTekst } from "@/lib/invoer-tekst";
import { t } from "@/lib/teksten";
import { EenRegelBalk, EenRegelLijst, itemOpdracht, useEenRegel, useRegelBron, type EenRegelStand } from "./EenRegel";
import { Chips, ChipsGelezen, PlekChip, useInvoerveld, type Terug } from "./Invoerregel";
import { closeItem, openItem } from "./ItemPanel";
import { LabsLabel, LabsRegel, useLab } from "./Labs";
import { openPlek } from "./open-plek";
import { opslaan } from "./opslaan";
import { offerUndo } from "./UndoLayer";
import { showToast } from "./Toast";

/**
 * "+" op de telefoon (Labs, mobiel-duim): een blad onderin, boven het toetsenbord. Wat je typt, landt op de plek die
 * open staat (Mijn dag, dit bord, deze lijst, dit item); de chips erboven zeggen waar, en één tik kiest iets anders.
 * Enter bewaart en het veld blijft open voor de volgende. Zo is er altijd één manier: typen en Enter.
 */

const ICOON: Record<BladPlek["soort"], typeof Kanban> = { todo: ListChecks, "bij-item": ListChecks, update: MessageSquare, bord: Kanban, notitie: NotebookText };
const VOORBEELD = { todo: "blad.voorbeeldTodo", "bij-item": "blad.voorbeeldTodo", update: "blad.voorbeeldUpdate", bord: "blad.voorbeeldItem", notitie: "blad.voorbeeldNotitie" } as const;

/** Wat er nog in het veld stond toen het blad dichtging: dat staat er de volgende keer weer. */
let concept = "";

/** Eén ding om te bewaren: wat er naar de server gaat, wat de melding zegt en hoe het weer weggaat. */
interface Opdracht {
  titel: string;
  melding: string;
  send: () => Promise<{ ok: true; id: string; melding?: string; planned?: boolean } | { ok: false; error?: string }>;
  weg: (r: { id: string; planned?: boolean }) => Promise<unknown>;
  /** Bij een update staat het item al open. */
  openen?: (id: string) => void;
}

export function Vastlegblad({ terug: terugNaar, sluit }: { terug: string; sluit: () => void }) {
  const router = useRouter();
  const eenRegel = useLab("een-regel");
  // Wat er openstond toen je op + drukte. Het blad gaat dicht zodra je ergens anders heen gaat.
  const [{ open, ververs }] = useState(openPlek);
  const [plekken] = useState(() => bladPlekken(window.location.pathname, open));
  const [gekozen, setGekozen] = useState(0);
  const plek = plekken[gekozen]!;
  const vandaag = amsterdam(Date.now()).day;
  const isTodo = plek.soort === "todo";

  // Wie bij dit bord kan, voor @naam.
  const [personen, setPersonen] = useState<Persoon[]>([]);
  const personenVraag = useRef<Promise<Persoon[]> | null>(null);
  const bordMetPersoon = plek.soort === "bord" && plek.bord.persoon ? plek.bord.id : null;
  useEffect(() => {
    if (!bordMetPersoon) return;
    personenVraag.current ??= boardPeopleAction(bordMetPersoon).catch(() => []);
    void personenVraag.current.then(setPersonen);
  }, [bordMetPersoon]);

  // Eén regel (Labs): in een to-do ook # voor een bord en @ voor een collega, net als in Mijn werk.
  const stand = useRegelBron(eenRegel && isTodo);
  const { laad } = stand;
  useEffect(() => laad(), [laad]);
  const er = useRef<EenRegelStand | null>(null);

  const invoerPlek: Plek = { vandaag, mijnDag: isTodo };
  const v = useInvoerveld({
    plek: invoerPlek,
    opties: isTodo ? stand.opties() : bladOpties(plek, personen),
    mag: () => er.current?.mag() ?? true,
    onToets: (e) => {
      if (er.current?.onToets(e)) return true;
      if (e.key !== "Escape") return false;
      e.preventDefault();
      e.stopPropagation();
      sluit();
      return true;
    },
    onSubmit: (regel, terug) => void bewaar(plek, regel, terug),
  });
  const { invoer, veld, focus } = v;
  const regel = useEenRegel({ stand, invoer, vandaag, el: v.el, zetTekst: v.zetTekst });
  er.current = regel;

  // Meteen typen: nog binnen de tik, anders opent een iPhone het toetsenbord niet.
  const blad = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = v.el();
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen bij het openen
  }, []);
  // De melding met Openen en Ongedaan maken komt boven het blad, ook als dat hoger wordt.
  useLayoutEffect(() => {
    const el = blad.current;
    if (!el) return;
    const stijl = document.documentElement.style;
    const o = new ResizeObserver(() => stijl.setProperty("--blad", `${Math.round(el.offsetHeight)}px`));
    o.observe(el);
    return () => {
      o.disconnect();
      stijl.removeProperty("--blad");
    };
  }, []);
  // Dicht met tekst erin: niets raakt kwijt.
  const [begin] = useState(concept);
  const tekst = useRef("");
  tekst.current = invoer.tekst;
  useEffect(() => () => { concept = tekst.current.trim() ? tekst.current : ""; }, []);

  const opdrachtVoor = (p: BladPlek, r: Regel): Opdracht => {
    const titel = r.titel;
    switch (p.soort) {
      case "todo": {
        // Het bord uit de regel, met de groep die je in de balk koos.
        const uitRegel = bordVan(r, stand.bron), keus = er.current?.bord;
        const bord = uitRegel && keus?.id === uitRegel.id ? keus : uitRegel;
        if (bord) {
          return {
            titel, melding: t("eenRegel.gemaakt", { bord: bord.title }),
            send: () => maakRegelItemAction(itemOpdracht(r, bord)),
            weg: (x) => undoQuickAddMyWork(x.id),
            openen: openItem,
          };
        }
        return {
          titel, melding: waarTekst(r, vandaag),
          send: async () => {
            const x = await quickAddMyWork(opdrachtVan(r), undefined, false, { myDay: r.mijnDag ? vandaag : null, list: p.lijst?.id });
            return x.ok ? { ok: true, id: x.id, planned: x.planned } : x;
          },
          weg: (x) => undoQuickAddMyWork(x.id, x.planned ? vandaag : undefined),
          openen: openItem,
        };
      }
      case "bij-item":
        return {
          titel, melding: waarTekst({ deadline: r.deadline, mijnDag: false, item: p.item.naam }, vandaag),
          send: async () => {
            const x = await quickAddMyWork(opdrachtVan(r), p.item.id);
            return x.ok ? { ok: true, id: x.id } : x;
          },
          weg: (x) => undoQuickAddMyWork(x.id),
          openen: openItem,
        };
      case "update":
        return {
          titel, melding: t("vastgelegd.update"),
          send: () => addCommentAction(p.item.id, { body: titel }),
          weg: (x) => deleteCommentAction(x.id),
        };
      case "bord":
        return {
          titel, melding: t("palet.itemGemaakt", { bord: p.bord.naam }),
          send: () => addDatabaseRow(p.bord.id, { title: titel, props: bladWaarden(r, p.bord) }).then((x) => ({ ok: true, id: x.id })),
          weg: (x) => deleteDatabaseRow(x.id),
          openen: openItem,
        };
      case "notitie": {
        const { lijst } = p;
        return {
          titel, melding: lijst ? t("blad.notitieGemaakt", { naam: lijst.naam }) : t("vastgelegd.notitie"),
          send: async () => {
            if (lijst?.gedeeld) return voegToeAanLijstAction(lijst.gedeeld, titel);
            const x = await quickAddNoteAction(titel, lijst && { lijst: lijst.lijst, label: lijst.label, vastgezet: lijst.vastgezet });
            // Kon hij niet in de lijst, zeg dan ook niet dat hij daar staat.
            return { ok: true, id: x.id, ...(x.opPlek ? {} : { melding: t("vastgelegd.notitie") }) };
          },
          weg: (x) => deleteDatabaseRow(x.id),
          openen: (id) => router.push(`/notities?notitie=${id}`),
        };
      }
    }
  };

  const bewaar = async (p: BladPlek, gelezen: Regel, terug: Terug) => {
    let r = gelezen;
    // Sneller dan de lijst met namen: dan lezen we de regel opnieuw zodra die er is.
    if (p.soort === "bord" && p.bord.persoon && !personen.length && /(^|\s)@\S/.test(terug.tekst)) {
      r = parseLine(terug.tekst, { vandaag }, bladOpties(p, (await personenVraag.current) ?? []));
    }
    if (!r.titel.trim()) return void terug.herstel();
    const o = opdrachtVoor(p, r);
    const gewijzigd = () => {
      if (p.soort === "update") window.dispatchEvent(new CustomEvent(COMMENTS_CHANGED, { detail: p.item.id }));
      else announceRowsChanged();
      ververs();
    };
    let poging = 0;
    void opslaan({
      apply: () => {
        // Bij Opnieuw: de teruggezette tekst weer weg, anders bewaar je hem twee keer.
        if (poging++) {
          terug.haalWeg();
          if (concept === terug.tekst) concept = "";
        }
        showToast(o.melding);
      },
      send: o.send,
      failure: (x) => !x.ok && (x.error ?? ""),
      commit: (x) => {
        if (!x.ok) return;
        gewijzigd();
        offerUndo(x.melding ?? o.melding, {
          label: t("invoer.weggehaald", { titel: o.titel }),
          run: async () => {
            const weg = await o.weg(x) as { ok?: boolean; error?: string } | void;
            if (weg && weg.ok === false) throw new Error(weg.error);
            if (new URLSearchParams(window.location.search).get("item") === x.id) closeItem();
            gewijzigd();
            return { restored: 1, skipped: 0 };
          },
        }, o.openen ? { actions: [{ label: t("invoer.openen"), run: () => { sluit(); o.openen!(x.id); } }] } : {});
      },
      // Mislukt: de tekst terug in het veld. Is het blad al dicht, dan staat hij er de volgende keer weer.
      revert: () => {
        if (!terug.herstel() && !blad.current?.isConnected && !concept) concept = terug.tekst;
      },
    });
  };

  const meer = `/vastleggen?${new URLSearchParams({ terug: terugNaar, ...(open.item ? { item: open.item.id } : {}), ...(invoer.tekst.trim() ? { text: invoer.tekst.trim() } : {}) })}`;
  const metBalk = isTodo && Boolean(regel.bron);
  return (
    <>
      <div className="blad-achter" aria-hidden onClick={sluit} />
      <section ref={blad} className="blad" role="dialog" aria-label={t("onderbalk.vastleggen")}
        onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.stopPropagation(); sluit(); } }}>
        <header className="blad-kop">
          <h2>{t("onderbalk.vastleggen")}</h2>
          <LabsLabel flag="mobiel-duim" />
          <span className="spacer" />
          <a className="blad-meer" href={meer} title={t("blad.meerUitleg")}>{t("blad.meer")}</a>
          <button type="button" className="icon-btn" aria-label={t("snel.sluit")} title={t("snel.sluit")} onClick={sluit}><X aria-hidden /></button>
        </header>
        <LabsRegel flag="mobiel-duim" />
        <div className="blad-plekken" role="group" aria-label={t("blad.waar")}>
          {plekken.map((p, i) => {
            const Icoon = ICOON[p.soort];
            return (
              <button key={plekSleutel(p)} type="button" className={"chip blad-plek " + (i === gekozen ? "c-green" : "c-gray")} aria-pressed={i === gekozen}
                // Het toetsenbord blijft open.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setGekozen(i); focus(); }}>
                <Icoon aria-hidden /> <span>{plekNaam(p)}</span>
              </button>
            );
          })}
        </div>
        <form className="mw-add" onSubmit={(e) => { e.preventDefault(); v.verstuur(); }}>
          <PlekChip invoer={invoer} plek={invoerPlek} naKlik={focus} uit={Boolean(regel.bord)} />
          <input {...veld} {...(isTodo ? regel.aria : {})} {...regel.volg} defaultValue={begin} enterKeyHint="done" placeholder={t(VOORBEELD[plek.soort])} aria-label={plekNaam(plek)} />
          <button type="submit" className="icon-btn" disabled={!invoer.heeftTekst} aria-label={t("mijnWerk.toevoegen")} title={t("mijnWerk.toevoegen")} onMouseDown={(e) => e.preventDefault()}>
            <ArrowRight aria-hidden />
          </button>
          {metBalk && <EenRegelLijst er={regel} />}
        </form>
        <div className="blad-onder">
          {metBalk ? (
            <EenRegelBalk er={regel} invoer={invoer} vandaag={vandaag} naKlik={focus} zwevend={false} />
          ) : (
            <>
              {plek.soort === "update" && <span>{t("snel.zichtbaar")}</span>}
              {invoer.regel.stukken.length > 0 && <><Chips invoer={invoer} vandaag={vandaag} naKlik={focus} /> <span className="invoer-wordt">{wordtTekst(invoer.regel, vandaag)}</span></>}
              <ChipsGelezen invoer={invoer} vandaag={vandaag} />
            </>
          )}
        </div>
      </section>
    </>
  );
}
