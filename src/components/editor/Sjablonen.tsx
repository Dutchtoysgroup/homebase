"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, LayoutTemplate, Search, X } from "lucide-react";
import { teamSjablonenAction, teamSjabloonVoorbeeldAction } from "@/app/actions";
import { LabsRegel } from "@/components/Labs";
import { WorkspaceLink } from "@/components/Preload";
import { HUB_DEFS, HUB_TEMPLATES, type HubTemplateId } from "@/lib/hub-templates";
import { useLiveTitles } from "@/lib/live-titles";
import { CATEGORIEEN, SJABLOON_IDS, categorieNaam, sjabloon, voorgesteld, zoekSjablonen, type Categorie, type Sectie, type SjabloonId } from "@/lib/paginasjablonen";
import { voorgesteldeTeamSjablonen, zoekTeamSjablonen, type TeamSjabloon } from "@/lib/team-sjabloon-model";
import { t } from "@/lib/teksten";
import { BlokkenVoorbeeld } from "./BlokkenVoorbeeld";

/** Wat je kiest: een pagina, een pagina met borden (de hubsjablonen), of een eigen sjabloon van een team. */
export type SjabloonKeuze = { soort: "eigen"; id: string; s: TeamSjabloon } | { soort: "pagina"; id: SjabloonId } | { soort: "borden"; id: HubTemplateId };

/** Waar deze pagina staat en wat er al boven staat, voor een lege pagina. */
export interface LegePagina {
  titel: string;
  icoon: string | null;
  /** Namen van dichtbij naar ver weg: de pagina erboven, dan de ruimte. */
  plek: string[];
  /** De ruimte van de pagina, en de eigen sjablonen van al je teams. */
  spaceId: string;
  eigen: TeamSjabloon[];
}

/**
 * Onder de eerste regel van een lege pagina: een paar sjablonen die passen bij de titel en het team. `.page-add` zorgt dat
 * de regel weg is zodra er iets op de pagina staat (globals.css), en terugkomt als alles weer weg is.
 */
export function SjabloonVoorstel({ pageId, pagina, kies, alles }: { pageId: string; pagina: LegePagina; kies: (k: SjabloonKeuze) => void; alles: () => void }) {
  const titel = useLiveTitles()(pageId, pagina.titel);
  // Wat je team zelf maakte, past beter dan wat Homebase bedacht: dat staat vooraan, met altijd nog één van Homebase.
  const eigen = useMemo(() => voorgesteldeTeamSjablonen(pagina.eigen, { titel, spaceId: pagina.spaceId }), [titel, pagina.eigen, pagina.spaceId]);
  const ids = useMemo(() => voorgesteld({ titel, plek: pagina.plek }, 4 - eigen.length), [titel, pagina.plek, eigen.length]);
  return (
    <section className="page-add sjab-voorstel" aria-label={t("sjablonen.titel")}>
      <LabsRegel flag="sjablonen" />
      <p className="muted">{t("sjablonen.begin")}</p>
      <div className="sjab-rij">
        {eigen.map((s) => (
          <button key={s.id} type="button" className="btn small" title={s.kort || t("teamsjabloon.banner", { team: s.team })} onClick={() => kies(uitTeam(s))}>
            <span aria-hidden>{s.icoon ?? "📄"}</span> <span className="sjab-naam">{s.naam}</span>
          </button>
        ))}
        {ids.map((id) => (
          <button key={id} type="button" className="btn small" title={sjabloon(id).kort} onClick={() => kies({ soort: "pagina", id })}>
            <span aria-hidden>{sjabloon(id).icoon}</span> {sjabloon(id).naam}
          </button>
        ))}
        <button type="button" className="btn ghost small" aria-haspopup="dialog" onClick={alles}>
          <LayoutTemplate aria-hidden /> {t("sjablonen.alle")}
        </button>
      </div>
    </section>
  );
}

type Filter = "alles" | "eigen" | Categorie | "borden";
const uitTeam = (s: TeamSjabloon): SjabloonKeuze => ({ soort: "eigen", id: s.id, s });
const sleutel = (k: SjabloonKeuze) => `${k.soort}:${k.id}`;
const pagina = (id: SjabloonId): SjabloonKeuze => ({ soort: "pagina", id });
const kop = (k: SjabloonKeuze) =>
  k.soort === "eigen" ? { icoon: k.s.icoon ?? "📄", naam: k.s.naam, kort: k.s.kort || k.s.team }
  : k.soort === "pagina"
    ? { icoon: sjabloon(k.id).icoon, naam: sjabloon(k.id).naam, kort: sjabloon(k.id).kort }
    : { icoon: HUB_DEFS[k.id].icon, naam: HUB_DEFS[k.id].name, kort: HUB_DEFS[k.id].description };

/** Alle sjablonen: per team of zoeken, met rechts hoe de pagina er ingevuld uitziet. Op een telefoon zijn dat twee schermen. */
export function SjabloonGalerij({ team, spaceId, bezig, kies, sluit }: { team: Categorie | null; spaceId?: string; bezig: boolean; kies: (k: SjabloonKeuze) => void; sluit: () => void }) {
  const venster = useRef<HTMLDialogElement>(null);
  const [vraag, setVraag] = useState("");
  const [filter, setFilter] = useState<Filter>("alles");
  const [gekozen, setGekozen] = useState<string | null>(null);
  /** Alleen op een telefoon: het voorbeeld in plaats van de lijst. */
  const [open, setOpen] = useState(false);
  const zoekveld = useRef<HTMLInputElement>(null);
  // Bij elk openen opnieuw: een collega kan er net een bewaard hebben. Lukt het niet, dan zijn die van Homebase er nog.
  const [eigen, setEigen] = useState<TeamSjabloon[] | null>(null);
  useEffect(() => {
    let live = true;
    void teamSjablonenAction().then((r) => live && setEigen(r.ok ? r.sjablonen : []), () => live && setEigen([]));
    return () => { live = false; };
  }, []);
  useEffect(() => {
    venster.current?.showModal();
    // showModal zet de focus op de eerste knop. Op een telefoon niet in het zoekveld: dan staat het toetsenbord ervoor.
    if (window.matchMedia("(pointer: fine)").matches) zoekveld.current?.focus();
    else venster.current?.focus();
  }, []);

  const lijst = useMemo<SjabloonKeuze[]>(() => {
    const q = vraag.trim().toLocaleLowerCase("nl");
    const borden = HUB_TEMPLATES.filter((id) => !q || `${HUB_DEFS[id].name} ${HUB_DEFS[id].description}`.toLocaleLowerCase("nl").includes(q)).map((id): SjabloonKeuze => ({ soort: "borden", id }));
    // Zoeken gaat altijd door alles heen: wie zoekt, wil niet eerst het goede team raden.
    // Eerst die van het team waar je nu bent.
    const vanMij = [...(eigen ?? [])].sort((a, b) => Number(b.spaceId === spaceId) - Number(a.spaceId === spaceId));
    if (q) return [...zoekTeamSjablonen(vraag, vanMij).map(uitTeam), ...zoekSjablonen(vraag).map(pagina), ...borden];
    if (filter === "eigen") return vanMij.map(uitTeam);
    if (filter === "borden") return borden;
    if (filter !== "alles") return SJABLOON_IDS.filter((id) => sjabloon(id).categorie === filter).map(pagina);
    // Alles: wat bij je team hoort eerst.
    const vanTeam = SJABLOON_IDS.filter((id) => sjabloon(id).categorie === team);
    return [...vanMij.map(uitTeam), ...[...new Set([...vanTeam, ...SJABLOON_IDS])].map(pagina), ...borden];
  }, [vraag, filter, team, eigen, spaceId]);
  const nu = lijst.find((k) => sleutel(k) === gekozen) ?? lijst[0];

  const pijl = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && nu && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!bezig) kies(nu);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if (!nu) return;
    e.preventDefault();
    const i = lijst.indexOf(nu) + (e.key === "ArrowDown" ? 1 : -1);
    const doel = lijst[Math.min(Math.max(i, 0), lijst.length - 1)];
    if (!doel) return;
    setGekozen(sleutel(doel));
    venster.current?.querySelector(`[data-sjabloon="${sleutel(doel)}"]`)?.scrollIntoView({ block: "nearest" });
  };
  const filters: [Filter, string][] = [["alles", t("sjablonen.iedereen")], ["eigen", t("teamsjabloon.eigen")], ...CATEGORIEEN.map((c): [Filter, string] => [c, categorieNaam(c)]), ["borden", t("sjablonen.borden")]];

  // Buiten de editor (die heeft eigen toetsen), en letters blijven hier: de C van "contract" is dan geen sneltoets.
  return createPortal(
    <dialog ref={venster} tabIndex={-1} onKeyDown={(e) => e.stopPropagation()} className="history-dialog sjab-dialog" data-open={open || undefined} onClose={sluit} aria-labelledby="sjab-titel" onClick={(e) => e.target === e.currentTarget && venster.current?.close()}>
      <header className="history-head">
        <button type="button" className="icon-btn sjab-terug" aria-label={t("sjablonen.terug")} onClick={() => setOpen(false)}><ArrowLeft aria-hidden /></button>
        <LayoutTemplate aria-hidden />
        <h2 id="sjab-titel">{t("sjablonen.titel")}</h2>
        <span className="spacer" />
        <button type="button" className="icon-btn" aria-label={t("sjablonen.sluiten")} onClick={() => venster.current?.close()}><X aria-hidden /></button>
      </header>
      <div className="sjab-body">
        <div className="sjab-kies" onKeyDown={pijl}>
          <label className="boards-search">
            <Search aria-hidden />
            <input ref={zoekveld} type="search" value={vraag} placeholder={t("sjablonen.zoek")} aria-label={t("sjablonen.zoek")} onChange={(e) => { setVraag(e.target.value); setGekozen(null); }} />
          </label>
          {!vraag.trim() && (
            <div className="sjab-filters" role="group" aria-label={t("sjablonen.titel")}>
              {filters.map(([f, naam]) => (
                <button key={f} type="button" className={"btn small " + (f === filter ? "active" : "ghost")} aria-pressed={f === filter} onClick={() => { setFilter(f); setGekozen(null); }}>{naam}</button>
              ))}
            </div>
          )}
          <ul className="sjab-lijst">
            {lijst.map((k) => {
              const s = kop(k);
              return (
                <li key={sleutel(k)}>
                  <button type="button" data-sjabloon={sleutel(k)} className={"history-item" + (k === nu ? " active" : "")} aria-pressed={k === nu} onClick={() => { setGekozen(sleutel(k)); setOpen(true); }}>
                    <span className="sjab-icoon" aria-hidden>{s.icoon}</span>
                    <b>{s.naam}</b>
                    <span className="muted">{s.kort}</span>
                  </button>
                </li>
              );
            })}
            {!lijst.length && (filter !== "eigen" || vraag.trim() || eigen) && <li className="muted history-empty">{t(filter === "eigen" && !vraag.trim() ? "teamsjabloon.eigenLeeg" : "sjablonen.niets")}</li>}
          </ul>
        </div>
        {nu && (
          <div className="sjab-voorbeeld">
            <div key={sleutel(nu)} className="sjab-blad">
              <h3><span aria-hidden>{kop(nu).icoon}</span> {kop(nu).naam}</h3>
              {nu.soort === "eigen" ? <EigenVoorbeeld s={nu.s} /> : nu.soort === "pagina" ? <PaginaVoorbeeld id={nu.id} /> : <BordenVoorbeeld id={nu.id} />}
            </div>
            <footer>
              {nu.soort === "eigen" && nu.s.magAanpassen && <WorkspaceLink href={`/p/${nu.id}`} className="btn ghost">{t("teamsjabloon.aanpassen")}</WorkspaceLink>}
              <button type="button" className="btn primary" disabled={bezig} onClick={() => kies(nu)}>{bezig ? t(nu.soort === "eigen" ? "teamsjabloon.bezig" : "sjablonen.bezig") : t("sjablonen.gebruik")}</button>
            </footer>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

function EigenVoorbeeld({ s }: { s: TeamSjabloon }) {
  const [blokken, setBlokken] = useState<unknown[] | null>(null);
  const [fout, setFout] = useState(false);
  useEffect(() => {
    let live = true;
    void teamSjabloonVoorbeeldAction(s.id).then((r) => live && (r.ok ? setBlokken(r.blokken) : setFout(true)), () => live && setFout(true));
    return () => { live = false; };
  }, [s.id]);
  return (
    <>
      <p className="muted">{s.kort && <>{s.kort}<br /></>}{s.maker ? t("teamsjabloon.van", { team: s.team, naam: s.maker }) : s.team}</p>
      {fout && <p role="alert">{t("teamsjabloon.bestaatNiet")}</p>}
      {blokken && <BlokkenVoorbeeld blokken={blokken as Parameters<typeof BlokkenVoorbeeld>[0]["blokken"]} />}
    </>
  );
}

function PaginaVoorbeeld({ id }: { id: SjabloonId }) {
  const s = sjabloon(id);
  return (
    <>
      <p className="muted">{s.uitleg}</p>
      <p className="sjab-label">{t("sjablonen.zoZietHetEruit")}</p>
      {s.secties.map((x) => (
        <section key={x.kop}>
          <h4>{x.kop}</h4>
          <SectieVoorbeeld s={x} />
        </section>
      ))}
    </>
  );
}

function SectieVoorbeeld({ s }: { s: Sectie }) {
  if (s.soort === "tabel") {
    return (
      <table>
        <thead><tr>{s.kolommen.map((k) => <th key={k} scope="col">{k}</th>)}</tr></thead>
        <tbody>{s.voorbeeld.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    );
  }
  const regels = "vast" in s ? s.vast : s.voorbeeld;
  if (s.soort === "tekst") return regels.map((r) => <p key={r}>{r}</p>);
  if (s.soort === "stappen") return <ol>{regels.map((r) => <li key={r}>{r}</li>)}</ol>;
  return <ul className={s.soort === "vink" ? "sjab-vink" : undefined}>{regels.map((r) => <li key={r}>{r}</li>)}</ul>;
}

function BordenVoorbeeld({ id }: { id: HubTemplateId }) {
  const def = HUB_DEFS[id];
  const n = def.boards.reduce((som, b) => som + b.recipes.length, 0);
  return (
    <>
      <p className="muted">{def.intro}</p>
      <p className="sjab-label">{t("sjablonen.watKrijgJe")}</p>
      <ul>
        {def.boards.map((b) => <li key={b.title}>{t("sjablonen.bordMet", { bord: b.title, groepen: b.groups.map(([g]) => g).join(", ") })}</li>)}
        {def.boards.map((b) => b.form && <li key={b.form.title}>{t("sjablonen.formulier", { naam: b.form.title })}</li>)}
        {n > 0 && <li>{t("sjablonen.automatiseringen", { n })}</li>}
      </ul>
    </>
  );
}
