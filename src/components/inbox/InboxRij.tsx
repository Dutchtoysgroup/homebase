"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlarmClock, Archive, Bookmark, BookmarkX, Check, ChevronRight, Clock, Inbox as InboxIcon, MessageSquare, MoreHorizontal, PanelRight, Reply, RotateCcw, Undo2, UserCheck } from "lucide-react";
import { regelStandAction } from "@/app/inbox-actions";
import type { RegelStand } from "@/lib/inbox-nul";
import { AvatarFace } from "@/components/Avatar";
import { ROWS_CHANGED } from "@/components/database/useDatabase";
import { Bone } from "@/components/Skeletons";
import { vraagtArchiveren } from "@/components/ArchiveerBijMelding";
import { SnelRij } from "@/components/SnelRij";
import { VerzoekBijMelding } from "@/components/TeamVerzoekKnoppen";
import { describe } from "@/components/NotificationText";
import { dagInfo } from "@/lib/datum";
import { notificationLine } from "@/lib/notification-text";
import { deadlineTekst, geleden, herinneringTekst, kortMoment, samenvatting, terugReden, wieTekst, type InboxMelding, type InboxRegel, type InboxWeergave } from "@/lib/inbox-nul-model";
import { t } from "@/lib/teksten";
import { metToets } from "./toetsen";

/**
 * Eén regel van Inbox naar nul: één item met al zijn meldingen. Vaste vakken (CSS-grid), zodat niets verspringt: open/
 * dicht, wie, titel en samenvatting, bord, moment en acties. De knoppen voor Afhandelen, Later, Antwoorden en Openen
 * verschijnen op een computer bij aanwijzen of op de actieve regel, en staan óók in het menu ⋯ (spelregel "de muis
 * verliest nooit iets"); op een touchscherm zijn ze altijd zichtbaar.
 */

export interface RijActies {
  afhandelen: (r: InboxRegel) => void;
  later: (r: InboxRegel, anker: HTMLElement | null) => void;
  antwoorden: (r: InboxRegel) => void;
  openen: (r: InboxRegel) => void;
  klap: (r: InboxRegel, open?: boolean) => void;
  /** Geeft terug of het lukte. */
  pakOp: (r: InboxRegel) => Promise<boolean>;
  bewaren: (r: InboxRegel) => void;
  /** Op Mijn dag, of eraf. */
  mijnDag: (r: InboxRegel) => void;
  /** Meteen op later, zonder de kiezer: tot morgen of tot volgende week. */
  snelLater: (r: InboxRegel, wanneer: "morgen" | "volgendeWeek") => void;
  archiveer: (r: InboxRegel) => void;
  terugNaarTeDoen: (r: InboxRegel) => void;
  nuTerug: (r: InboxRegel) => void;
  actief: (r: InboxRegel) => void;
  /** Zet de focus (terug) op de regel zelf. */
  naarRij: (r: InboxRegel) => void;
  verstuur: (r: InboxRegel, tekst: string) => void;
  annuleer: (r: InboxRegel) => void;
  concept: (r: InboxRegel, tekst?: string) => string;
}

const MAX_GEBEURTENISSEN = 8;

const initialen = (naam: string) => {
  const d = naam.trim().split(/\s+/);
  return ((d[0]?.[0] ?? "") + (d.length > 1 ? d[d.length - 1][0] : "")).toUpperCase() || "?";
};

/** De zin van één melding; een zelf gezette herinnering heet geen deadline (IB-12), en zegt wat je zelf koos. */
export function regelTekst(n: InboxMelding) {
  const zei = n.kind === "reminder" ? herinneringTekst(n.details) : null;
  if (zei) return { icon: AlarmClock, text: <>{zei}</> };
  return describe(n) ?? { icon: InboxIcon, text: <>{notificationLine(n)}</> };
}

export function regelTitel(r: InboxRegel): string {
  if (r.titel) return r.titel;
  const n = r.meldingen[0];
  // Een melding zonder pagina (zoals "voegde je toe aan een ruimte"): de melding zelf.
  if (n && r.key.startsWith("n:")) return notificationLine(n);
  return t("inboxNul.geenToegang");
}

/** Gewone afhandelactie per weergave: in Afgehandeld (en bij gelezen regels in een filter) is het "terug naar Te doen". */
export function isTerugzetten(r: InboxRegel, weergave: InboxWeergave) {
  return weergave === "done" || ((weergave === "mentions" || weergave === "assigned" || weergave === "saved") && r.ongelezen === 0 && !r.later);
}

function Gezicht({ r }: { r: InboxRegel }) {
  const w = r.wie[0];
  if (!w) {
    const Icon = r.meldingen[0] ? regelTekst(r.meldingen[0]).icon : InboxIcon;
    return (
      <span className="avatar small inul-icoon" aria-hidden>
        <Icon />
      </span>
    );
  }
  return (
    <span className="inul-gezicht" aria-hidden>
      <span className="avatar small">
        <AvatarFace userId={w.id}>{initialen(w.naam)}</AvatarFace>
      </span>
      {r.wie.length > 1 && <span className="inul-meer-wie">+{r.wie.length - 1}</span>}
    </span>
  );
}

function InboxRijBasis({
  r,
  index,
  weergave,
  actief,
  uitgeklapt,
  antwoorden,
  weg,
  acties,
  rijRef,
}: {
  r: InboxRegel;
  index: number;
  weergave: InboxWeergave;
  actief: boolean;
  uitgeklapt: boolean;
  antwoorden: boolean;
  weg: boolean;
  acties: RijActies;
  rijRef: (key: string, el: HTMLDivElement | null) => void;
}) {
  const later = useRef<HTMLButtonElement>(null);
  const tab = actief ? 0 : -1;
  const titel = regelTitel(r);
  // Alleen een herinnering die je zelf zette: dan meteen wat je zei, in plaats van "1 herinnering".
  const sam = (r.meldingen.length === 1 && r.meldingen[0].kind === "reminder" && herinneringTekst(r.meldingen[0].details)) || samenvatting(r.soorten);
  const deadline = r.deadline ? dagInfo(r.deadline) : null;
  const wie = wieTekst(r.wie);
  const reden = weergave === "todo" && r.terug ? terugReden(r.terug) : null;
  const moment = weergave === "later" && r.later ? kortMoment(r.later.tot) : geleden(r.laatste);
  const momentLang = weergave === "later" && r.later ? t("inboxNul.komtTerug", { wanneer: kortMoment(r.later.tot) }) : new Date(r.laatste).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "medium", timeStyle: "short" });
  const terugzetten = isTerugzetten(r, weergave);
  const kanAntwoorden = Boolean(r.pageId && (r.antwoordOp || r.magReageren));
  const kanOpenen = Boolean(r.pageId || r.meldingen[0]?.spaceId);
  const label = [reden, titel, sam, r.vraag ? t("inboxNul.vraagAanJou") : "", wie, r.deadline ? deadlineTekst(r.deadline) : "", r.bord, weergave === "later" ? momentLang : moment, r.ongelezen ? "" : t("inboxNul.gelezen")].filter(Boolean).join(". ");

  // Een verzoek voor een team: Goedkeuren en Afwijzen staan er altijd bij, ook zonder openklappen.
  const verzoek = r.meldingen.find((n) => n.kind === "teamRequest");
  // "Archiveren?" bij een stil bord: antwoorden kan hier meteen (IB-17).
  const stil = r.meldingen.some(vraagtArchiveren);
  const afhandelLabel = terugzetten ? t("inboxNul.terugNaarTeDoen") : t("inboxNul.afhandelen");

  return (
    <div className={"inul-rij-wrap" + (weg ? " weg" : "")} role="presentation">
      <div className="inul-rij-binnen" role="presentation">
        <div
          ref={(el) => rijRef(r.key, el)}
          id={`inul-rij-${index}`}
          role="row"
          aria-rowindex={index + 1}
          aria-selected={actief}
          aria-expanded={uitgeklapt}
          aria-label={label}
          tabIndex={tab}
          data-key={r.key}
          className={"inul-rij" + (actief ? " actief" : "") + (r.ongelezen ? " ongelezen" : "") + (reden ? " terug" : "")}
          onFocus={(e) => {
            if (e.target === e.currentTarget || !actief) acties.actief(r);
          }}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("button, a, input, textarea")) return;
            acties.openen(r);
          }}
        >
          <span role="gridcell" className="inul-c-klap">
            <button type="button" className="inul-klap" tabIndex={tab} aria-label={uitgeklapt ? t("inboxNul.inklappen") : t("inboxNul.uitklappen")} title={metToets(uitgeklapt ? t("inboxNul.inklappen") : t("inboxNul.uitklappen"), uitgeklapt ? "inklappen" : "uitklappen")} aria-expanded={uitgeklapt} onClick={() => acties.klap(r)}>
              <ChevronRight aria-hidden />
            </button>
          </span>
          <span role="gridcell" className="inul-c-wie">
            <Gezicht r={r} />
          </span>
          <span role="gridcell" className="inul-c-tekst">
            <span className="inul-titel">{titel}</span>
            <span className="inul-sub">
              {reden && (
                <span className="inul-terug">
                  <Undo2 aria-hidden /> {reden}
                </span>
              )}
              {weergave !== "later" && r.later && (
                <span className="inul-terug inul-later-chip">
                  <Clock aria-hidden /> {kortMoment(r.later.tot)}
                </span>
              )}
              <span className="inul-sam">{sam}</span>
              {r.vraag && <span className="inul-vraag"> · {t("inboxNul.vraagAanJou")}</span>}
              {wie && <span className="inul-sub-wie"> · {wie}</span>}
              {r.deadline && <span className={"inul-deadline" + (deadline?.late ? " is-late" : "")}> · {deadlineTekst(r.deadline)}</span>}
              {r.bord && <span className="inul-sub-bord"> · {r.bord}</span>}
              <span className="inul-sub-tijd"> · {moment}</span>
            </span>
          </span>
          <span role="gridcell" className="inul-c-bord" title={r.bord ?? undefined}>
            {r.bord}
          </span>
          <span role="gridcell" className="inul-c-tijd">
            <time dateTime={weergave === "later" && r.later ? r.later.tot : r.laatste} title={momentLang}>
              {moment}
            </time>
          </span>
          <span role="gridcell" className="inul-c-acties">
            <button type="button" className="icon-btn inul-knop inul-knop-af" tabIndex={tab} aria-label={afhandelLabel} title={metToets(afhandelLabel, "afhandelen")} onClick={() => (terugzetten ? acties.terugNaarTeDoen(r) : acties.afhandelen(r))}>
              {terugzetten ? <RotateCcw aria-hidden /> : <Check aria-hidden />}
            </button>
            <button ref={later} type="button" className="icon-btn inul-knop inul-hover" tabIndex={tab} aria-label={t("inboxNul.later")} title={metToets(t("inboxNul.later"), "later")} onClick={() => acties.later(r, later.current)}>
              <Clock aria-hidden />
            </button>
            <button type="button" className="icon-btn inul-knop inul-hover" tabIndex={tab} aria-label={t("inboxNul.antwoorden")} title={kanAntwoorden ? metToets(t("inboxNul.antwoorden"), "antwoorden") : t("inboxNul.antwoordenKanNiet")} disabled={!kanAntwoorden} onClick={() => acties.antwoorden(r)}>
              <Reply aria-hidden />
            </button>
            <button type="button" className="icon-btn inul-knop inul-hover" tabIndex={tab} aria-label={t("inboxNul.openen")} title={metToets(t("inboxNul.openen"), "openen")} disabled={!kanOpenen} onClick={() => acties.openen(r)}>
              <PanelRight aria-hidden />
            </button>
            <RijMenu r={r} weergave={weergave} tab={tab} acties={acties} uitgeklapt={uitgeklapt} kanAntwoorden={kanAntwoorden} kanOpenen={kanOpenen} terugzetten={terugzetten} laterAnker={later} />
          </span>
        </div>
        {verzoek && <div className="inul-verzoek" role="presentation"><VerzoekBijMelding n={verzoek} tab={tab} /></div>}
        {stil && (
          <div className="inul-verzoek" role="presentation">
            <span className="verzoek-knoppen">
              <button type="button" className="btn small" tabIndex={tab} onClick={() => acties.archiveer(r)}><Archive aria-hidden /> {t("bord.archiveren")}</button>
            </span>
          </div>
        )}
        {uitgeklapt && <Uitgeklapt r={r} antwoorden={antwoorden} acties={acties} />}
      </div>
    </div>
  );
}

export const InboxRij = memo(InboxRijBasis);

/**
 * De losse gebeurtenissen; bij R de stand van het item, de laatste twee updates en het antwoordveld. Tot die geladen
 * zijn (of als dat niet lukt) staan de meldingen er, met dezelfde maat, zodat het antwoordveld op zijn plek blijft.
 */
function Uitgeklapt({ r, antwoorden, acties }: { r: InboxRegel; antwoorden: boolean; acties: RijActies }) {
  const lijst = antwoorden ? r.meldingen.filter((n) => n.kind === "comment" || n.kind === "mention").slice(0, 2).reverse() : r.meldingen.slice(0, MAX_GEBEURTENISSEN);
  const rest = antwoorden ? 0 : r.meldingen.length - lijst.length;
  const stand = useStand(antwoorden ? r.pageId : null);
  const pak = async () => {
    if (await acties.pakOp(r)) document.getElementById(`inul-antwoord-${r.key}`)?.focus();
  };
  return (
    <div className="inul-uit" role="presentation">
      {(r.itemOf || r.persoonKolom) && (antwoorden || r.persoonKolom) && (
        <p className="inul-stand">
          {antwoorden && r.itemOf && !stand && <Bone w={180} h={14} style={{ margin: 0 }} />}
          {stand?.status && <span className={`chip c-${stand.status.kleur}`}>{stand.status.naam}</span>}
          {stand && r.itemOf && <span>{stand.eigenaren.length ? stand.eigenaren.join(", ") : t("inboxNul.stand.niemand")}</span>}
          {stand?.deadline && <span className={!stand.klaar && dagInfo(stand.deadline)?.late ? "is-late" : ""}>{deadlineTekst(stand.deadline)}</span>}
          {r.persoonKolom && !stand?.ikErbij && (
            <button type="button" className="btn small" onClick={() => void pak()}>
              <UserCheck aria-hidden /> {t("inboxNul.pakOp.knop")}
            </button>
          )}
        </p>
      )}
      <ul className="inul-gebeurtenissen">
        {stand?.updates.map((u) => (
          <li key={u.id}>
            <MessageSquare aria-hidden className="inul-geb-icoon" />
            <span className="inul-geb-tekst inul-update"><b>{u.wie}</b> {u.tekst}</span>
            <time dateTime={u.op}>{geleden(u.op)}</time>
          </li>
        ))}
        {!stand && lijst.map((n) => {
          const d = regelTekst(n);
          const Icon = d.icon;
          return (
            <li key={n.id} className={n.read ? "" : "ongelezen"}>
              <Icon aria-hidden className="inul-geb-icoon" />
              <span className="inul-geb-tekst">{d.text}</span>
              <time dateTime={n.createdAt}>{geleden(n.createdAt)}</time>
            </li>
          );
        })}
        {rest > 0 && (
          <li className="inul-geb-meer">
            <button type="button" className="link-btn" tabIndex={-1} onClick={() => acties.openen(r)}>
              {t("inboxNul.nogMeer", { n: rest })}
            </button>
          </li>
        )}
      </ul>
      {antwoorden && <Antwoordveld r={r} acties={acties} />}
    </div>
  );
}

/** Haalt de stand van het item op zodra het antwoordveld opengaat, en opnieuw als er iets aan een item verandert. */
function useStand(pageId: string | null): RegelStand | null {
  const [stand, setStand] = useState<RegelStand | null>(null);
  useEffect(() => {
    if (!pageId) return;
    let weg = false;
    const laad = () => void regelStandAction(pageId).then((r) => { if (!weg && r.ok) setStand(r.stand); }, () => {});
    laad();
    window.addEventListener(ROWS_CHANGED, laad);
    return () => {
      weg = true;
      window.removeEventListener(ROWS_CHANGED, laad);
    };
  }, [pageId]);
  return pageId ? stand : null;
}

function Antwoordveld({ r, acties }: { r: InboxRegel; acties: RijActies }) {
  const [tekst, setTekst] = useState(() => acties.concept(r));
  const veld = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    veld.current?.focus();
  }, []);
  const verstuur = () => {
    if (tekst.trim()) acties.verstuur(r, tekst.trim());
  };
  return (
    <form
      className="inul-antwoord"
      onSubmit={(e) => {
        e.preventDefault();
        verstuur();
      }}
    >
      <label className="inul-antwoord-label" htmlFor={`inul-antwoord-${r.key}`}>
        {r.antwoordOp ? t("inboxNul.antwoordOp") : t("inboxNul.nieuweUpdate")}
      </label>
      <textarea
        id={`inul-antwoord-${r.key}`}
        ref={veld}
        value={tekst}
        rows={2}
        maxLength={10000}
        placeholder={t("inbox.antwoordPlaats")}
        onChange={(e) => {
          setTekst(e.target.value);
          acties.concept(r, e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            verstuur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            acties.annuleer(r);
          }
        }}
      />
      <span className="inul-antwoord-knoppen">
        <button type="button" className="btn ghost small" onClick={() => acties.annuleer(r)}>
          {t("inboxNul.annuleren")} <kbd>Esc</kbd>
        </button>
        <button type="submit" className="btn primary small" disabled={!tekst.trim()}>
          {t("inboxNul.versturen")} <kbd className="inul-kbd-op-knop">Ctrl Enter</kbd>
        </button>
      </span>
    </form>
  );
}

/** Het menu ⋯ van een regel: alle acties, ook die met een knop. */
function RijMenu({
  r,
  weergave,
  tab,
  acties,
  uitgeklapt,
  kanAntwoorden,
  kanOpenen,
  terugzetten,
  laterAnker,
}: {
  r: InboxRegel;
  weergave: InboxWeergave;
  tab: number;
  acties: RijActies;
  uitgeklapt: boolean;
  kanAntwoorden: boolean;
  kanOpenen: boolean;
  terugzetten: boolean;
  laterAnker: React.RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const knop = useRef<HTMLButtonElement>(null);
  const paneel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !knop.current) return;
    const r = knop.current.getBoundingClientRect();
    const breed = 248;
    const h = paneel.current?.offsetHeight ?? 260;
    const left = Math.max(8, Math.min(r.right - breed, window.innerWidth - breed - 8));
    const onder = r.bottom + 4;
    setPos({ top: onder + h > window.innerHeight - 8 && r.top - h - 4 > 8 ? r.top - h - 4 : onder, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // De eerste gewone keuze (Afhandelen), niet de snelle rij erboven: ⋯ en dan Enter blijft hetzelfde doen.
    paneel.current?.querySelector<HTMLButtonElement>(".menu button:not(:disabled)")?.focus();
    const buiten = (e: MouseEvent) => {
      if (!paneel.current?.contains(e.target as Node) && !knop.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", buiten);
    return () => document.removeEventListener("mousedown", buiten);
  }, [open]);

  // `blijft`: de regel blijft staan en er gaat niets open; dan gaat de focus terug naar de regel (IB-2).
  const doe = (fn: () => void, blijft?: boolean) => () => {
    setOpen(false);
    if (blijft) acties.naarRij(r);
    fn();
  };

  const kanMijnDag = Boolean(r.pageId && (r.itemOf || r.soorten.herinnering));
  const items: { key: string; icon: React.ElementType; label: string; toets?: string; run: () => void; disabled?: boolean; blijft?: boolean }[] = [
    terugzetten
      ? { key: "af", icon: RotateCcw, label: t("inboxNul.terugNaarTeDoen"), toets: "E", run: () => acties.terugNaarTeDoen(r) }
      : { key: "af", icon: Check, label: t("inboxNul.afhandelen"), toets: "E", run: () => acties.afhandelen(r) },
    { key: "later", icon: Clock, label: weergave === "later" ? t("inboxNul.anderMoment") : t("inboxNul.laterMenu"), toets: "L", run: () => acties.later(r, laterAnker.current ?? knop.current) },
    ...(weergave === "later" || r.later ? [{ key: "nu", icon: Undo2, label: t("inboxNul.nuTerug"), run: () => acties.nuTerug(r) }] : []),
    { key: "antw", icon: Reply, label: t("inboxNul.antwoorden"), toets: "R", run: () => acties.antwoorden(r), disabled: !kanAntwoorden },
    { key: "open", icon: PanelRight, label: t("inboxNul.openen"), toets: "Enter", run: () => acties.openen(r), disabled: !kanOpenen },
    { key: "klap", icon: ChevronRight, label: uitgeklapt ? t("inboxNul.inklappen") : t("inboxNul.uitklappen"), toets: uitgeklapt ? "←" : "→", run: () => acties.klap(r) },
    ...(r.persoonKolom ? [{ key: "pak", icon: UserCheck, label: t("inboxNul.pakOp.knop"), run: () => void acties.pakOp(r), blijft: true }] : []),
    { key: "bewaar", icon: r.bewaard ? BookmarkX : Bookmark, label: r.bewaard ? t("inbox.nietBewaren") : t("inbox.bewaren"), run: () => acties.bewaren(r), blijft: true },
  ];

  return (
    <>
      <button
        ref={knop}
        type="button"
        className="icon-btn inul-knop inul-meer"
        tabIndex={tab}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("inboxNul.meerActies", { titel: regelTitel(r) })}
        title={t("inboxNul.meerActiesKort")}
        onClick={() => setOpen((x) => !x)}
      >
        <MoreHorizontal aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={paneel}
            role="menu"
            aria-label={t("inboxNul.meerActiesKort")}
            className="popover inul-menu"
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: 248 }}
            onKeyDown={(e) => {
              e.stopPropagation();
              const knoppen = [...(paneel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
              const i = knoppen.indexOf(document.activeElement as HTMLButtonElement);
              if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
                knop.current?.focus();
              } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                e.preventDefault();
                knoppen[(i + 1) % knoppen.length]?.focus();
              } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                e.preventDefault();
                knoppen[(i - 1 + knoppen.length) % knoppen.length]?.focus();
              } else if (e.key === "Tab") {
                setOpen(false);
              }
            }}
          >
            <SnelRij
              rol="menuitem"
              mijnDag={{ uit: !kanMijnDag, titel: metToets(t("inboxNul.mijnDag"), "mijnDag"), run: doe(() => acties.mijnDag(r), true) }}
              morgen={doe(() => acties.snelLater(r, "morgen"))}
              volgendeWeek={doe(() => acties.snelLater(r, "volgendeWeek"))}
              uitleg={t("inboxNul.snelUitleg")}
            />
            <div className="menu">
              {items.map((it) => {
                const Icon = it.icon;
                return (
                  <button key={it.key} type="button" role="menuitem" className="menu-item" disabled={it.disabled} onClick={doe(it.run, it.blijft)}>
                    <Icon aria-hidden /> <span className="inul-menu-label">{it.label}</span>
                    {it.toets && <kbd>{it.toets}</kbd>}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

