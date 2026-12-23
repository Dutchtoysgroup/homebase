"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, Columns3, FileText, Kanban, LayoutDashboard, LayoutTemplate, List as ListIcon, PanelLeft, Plus, Search, SlidersHorizontal, SquarePen, Table2, X } from "lucide-react";
import { DOOR_MIJ_GEDEELD, GEDEELD_MET_MIJ, NOTITIE_SJABLONEN, RECENT, RECENT_ALLES, RECENT_MAX, sjabloonNaam, ZONDER_LIJST } from "@/lib/notities-model";
import { WorkspaceLink } from "@/components/Preload";
import { formatDay } from "@/lib/datum";
import { isGedeeldeLijst, notitieOpties } from "@/lib/notes-model";
import { t, type TekstKey } from "@/lib/teksten";
import { LabsLabel, LabsRegel } from "@/components/Labs";
import { Popover } from "../Popover";
import { NotesBoard } from "../notes-parts";
import { DeelRegel } from "./LijstDelen";
import { NotitieInvoer } from "./NotitieRegel";
import { NoteRows, useSelectieInBeeld } from "./NotesList";
import { NotitiesLijsten } from "./NotitiesSide";
import { SORT_LABELS, type Sort } from "./shared";
import type { NotesUi } from "./useNotesController";

/** In de lijst van een collega blijft de titel zoals je hem typt: labels en prioriteit zijn van de eigenaar. */
export const ALLEEN_TITEL = { datum: false, prioriteit: false, labels: false };
const SORTERINGEN: Sort[] = ["updated", "created", "title"];

/** Het midden van Notities zonder to-do's: de invoer met sjablonen, zoeken in alles, en de lijst of het bord. */
export function NotitiesList({ ui }: { ui: NotesUi }) {
  const { addRef, boardColumns, closed, create, currentOption, deelNamen, editable, gedeeldeLijst, groups, naDelen, itemBody, list, listRef, listTitle, listView, noteItem, onBoardDrop, openMenu, paginas, query, recent, select, selectedId, setSideOpen, sideOpen, toggleClosed, visibleItems, zoek } = ui;
  useSelectieInBeeld(ui);
  const zoekt = Boolean(query.trim());
  const bord = listView === "board" && !zoekt;
  // Gedeeld met mij: ook de pagina's en borden, van iedereen of van één collega. Zoeken gaat hier over notities.
  const gedeeld = zoekt ? [] : list === GEDEELD_MET_MIJ ? paginas : list.startsWith("person:") ? paginas.filter((p) => p.owner.id === list.slice(7)) : [];
  const magToevoegen = gedeeldeLijst ? gedeeldeLijst.level === "edit" : editable;
  return (
    <section className="tt-middle nt-middle" aria-label={listTitle}>
      <div className="tt-middle-head">
        <button type="button" className="btn ghost small tt-side-toggle" onClick={() => setSideOpen((o) => !o)} aria-pressed={sideOpen} title={sideOpen ? t("notities.lijstenVerbergen") : t("notities.lijstenTonen")} aria-label={sideOpen ? t("notities.lijstenVerbergen") : t("notities.lijstenTonen")}>
          <PanelLeft aria-hidden />
        </button>
        <h2>{listTitle}</h2>
        {/* Telefoon (NT-13): de naam van de lijst is de knop waarmee je een andere kiest. */}
        <Popover label={`${t("notities2.kiesLijst")}: ${listTitle}`} trigger={<><span>{listTitle}</span> <ChevronDown aria-hidden /></>} triggerClassName="btn ghost nt-lijst-knop" className="nt-kiezer-pop" width={320}>
          {(close) => <LijstKiezer ui={ui} close={close} />}
        </Popover>
        <LabsLabel flag="alleen-notities" />
        <Weergave ui={ui} />
      </div>
      <LabsRegel flag="alleen-notities" className="nt-labs" />
      <DeelRegel eigen={currentOption} namen={currentOption && deelNamen(currentOption.id)} van={gedeeldeLijst} onChange={naDelen} />
      {magToevoegen && (
        <div className="nt-invoer">
          <NotitieInvoer labels={gedeeldeLijst ? null : ui.labelOptions} hidden={false} inputRef={addRef} shortcut onSubmit={(title, mayOpen) => create(title, { openBody: mayOpen })} placeholder={t("notities.toevoegen")} opties={gedeeldeLijst ? ALLEEN_TITEL : notitieOpties({ ...ui, alleenNotities: true })} />
          <NieuwKnop ui={ui} />
        </div>
      )}
      <ZoekVeld ui={ui} />
      {bord && gedeeld.length > 0 && <div className="nt-paginas bij-bord"><Paginas ui={ui} paginas={gedeeld} /></div>}
      {bord ? (
        <NotesBoard columns={boardColumns} selectedId={selectedId} onSelect={(id) => select(id)} renderCard={itemBody} onDrop={editable ? onBoardDrop : undefined} onContextMenu={openMenu} />
      ) : (
        <div className="tt-notes" ref={listRef}>
          {recent && recent.length > 0 && <Recent ui={ui} rijen={recent} />}
          {!recent && groups.map((g) => (
            <div key={g.key}>
              {g.label && (
                <button type="button" className="tt-group" onClick={() => g.collapsible && toggleClosed(g.key)} aria-expanded={g.collapsible ? !closed.includes(g.key) : undefined} disabled={!g.collapsible}>
                  {g.collapsible && <ChevronDown aria-hidden className={"tt-chevron" + (closed.includes(g.key) ? " closed" : "")} />}
                  {g.label} <span className="tt-count">{g.items.length}</span>
                </button>
              )}
              {!(g.collapsible && closed.includes(g.key)) && <NoteRows items={g.items} render={noteItem} selected={selectedId} />}
            </div>
          ))}
          {list === RECENT && !zoekt && !recent && closed.includes(RECENT_ALLES) && visibleItems.length > RECENT_MAX && (
            <button type="button" className="btn ghost small nt-alles" onClick={() => toggleClosed(RECENT_ALLES)}>{t("notities2.minderTonen")}</button>
          )}
          {gedeeld.length > 0 && <Paginas ui={ui} paginas={gedeeld} />}
          {!groups.length && !gedeeld.length && !(zoekt && zoek.status === "bezig") && (
            <div className="muted tt-empty">{zoekt ? <NietGevonden ui={ui} /> : t(leegTekst(list, magToevoegen))}</div>
          )}
        </div>
      )}
    </section>
  );
}

/** Recent, kort: de laatste notities en de lijsten waar je in werkte, door elkaar op tijd. */
function Recent({ ui, rijen }: { ui: NotesUi; rijen: NonNullable<NotesUi["recent"]> }) {
  const { counts, lijsten, noteItem, options, selectedId, setList, toggleClosed, visibleItems } = ui;
  const notities = rijen.filter((r) => r.soort === "notitie").length;
  return (
    <>
      <ul>
        {rijen.map((r) => {
          if (r.soort === "notitie") return noteItem(r.item, r.item.id === selectedId);
          const eigen = options.find((o) => `list:${o.id}` === r.key);
          const van = lijsten.find((l) => l.key === r.key);
          const lijst = eigen ?? van;
          if (!lijst) return null;
          return (
            <li key={r.key}>
              <button type="button" className="tt-note nt-lijst-rij" onClick={() => setList(r.key)}>
                <span className={`tt-dot c-${lijst.color}`} aria-hidden />
                <span className="tt-note-title"><span>{lijst.name || t("item.naamloos")}</span></span>
                <span className="tt-note-meta">{t("notities2.lijstTeller", { n: van ? van.aantal : (counts[r.key] ?? 0) })}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {visibleItems.length > notities && (
        <button type="button" className="btn ghost small nt-alles" onClick={() => toggleClosed(RECENT_ALLES)}>{t("notities2.allesTonen", { n: visibleItems.length })}</button>
      )}
    </>
  );
}

const PAGINA_ICOON = { pagina: FileText, dashboard: LayoutDashboard, bord: Kanban, tabel: Table2, item: FileText } as const;

/** De pagina's en borden die collega's met je delen; ze openen gewoon als pagina. */
function Paginas({ ui, paginas }: { ui: NotesUi; paginas: NotesUi["paginas"] }) {
  const { closed, list, today, toggleClosed } = ui;
  const open = !closed.includes("paginas");
  return (
    <div>
      <button type="button" className="tt-group" aria-expanded={open} onClick={() => toggleClosed("paginas")}>
        <ChevronDown aria-hidden className={"tt-chevron" + (open ? "" : " closed")} />
        {t("notities2.paginasKop")} <span className="tt-count">{paginas.length}</span>
      </button>
      {open && (
        <ul>
          {paginas.map((p) => {
            const Icoon = PAGINA_ICOON[p.soort];
            return (
              <li key={p.id}>
                <WorkspaceLink board={p.soort === "bord"} editor={p.soort === "pagina"} href={`/p/${p.id}`} className="tt-note nt-lijst-rij">
                  {p.icon ? <span className="page-emoji" aria-hidden>{p.icon}</span> : <Icoon aria-hidden />}
                  <span className="tt-note-title"><span>{p.title || t("item.naamloos")}</span></span>
                  <span className="tt-note-meta">{[t(`notities2.soort.${p.soort}`), list === GEDEELD_MET_MIJ && p.owner.name.split(/\s+/)[0], formatDay(p.updatedAt, { today, tijd: false })].filter(Boolean).join(" · ")}</span>
                </WorkspaceLink>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** De lijsten in een venster; het sluit als je er een kiest of maakt. */
function LijstKiezer({ ui, close }: { ui: NotesUi; close: () => void }) {
  const [begin] = useState(ui.list);
  useEffect(() => {
    if (ui.list !== begin) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- close is elke keer nieuw
  }, [ui.list]);
  return (
    <div className="tt-side nt-kiezer" onClick={(e) => (e.target as HTMLElement).closest(".tt-list, a") && close()}>
      <NotitiesLijsten ui={ui} />
    </div>
  );
}

function leegTekst(list: string, editable: boolean): TekstKey {
  if (list === GEDEELD_MET_MIJ || list.startsWith("person:")) return "notities2.gedeeldLeeg";
  if (isGedeeldeLijst(list)) return "lijstDelen.leeg";
  if (list === DOOR_MIJ_GEDEELD) return "notities2.doorMijLeeg";
  if (list === "pinned") return "notities2.vastgezetLeeg";
  if (list === ZONDER_LIJST) return "notities2.zonderLijstLeeg";
  if (list.startsWith("label:")) return "notities2.labelLeeg";
  if (list.startsWith("folder:")) return "notities2.mapLeeg";
  if (!editable) return "notities2.recentLeegLezen";
  return list === RECENT ? "notities2.recentLeeg" : "notities2.lijstLeeg";
}

/** Eén menu voor hoe de lijst eruitziet: Lijst of Bord, en de sortering (Recent is altijd op laatst gewijzigd). */
function Weergave({ ui }: { ui: NotesUi }) {
  const { list, listView, setListView, setSort, sort } = ui;
  const keuzes = !list.startsWith("person:") && !isGedeeldeLijst(list);
  const sorteert = list !== RECENT && listView === "list";
  const regel = (key: string, label: string, aan: boolean, icon: React.ReactNode, kies: () => void) => (
    <button key={key} type="button" className="menu-item" aria-pressed={aan} onClick={kies}>
      {icon}
      <span className="menu-label">{label}</span>
      {aan && <Check aria-hidden className="tt-menu-check" />}
    </button>
  );
  return (
    <Popover label={t("notities2.weergave")} trigger={<><SlidersHorizontal aria-hidden /> <span className="nt-weergave-tekst">{t("notities2.weergave")}</span></>} triggerClassName="btn ghost small nt-weergave" width={220}>
      {(close) => (
        <div className="menu">
          {keuzes && regel("list", t("notities2.lijst"), listView === "list", <ListIcon aria-hidden />, () => (setListView("list"), close()))}
          {keuzes && regel("board", t("notities2.bord"), listView === "board", <Columns3 aria-hidden />, () => (setListView("board"), close()))}
          {sorteert && <p className="menu-heading">{t("notities2.sorteren")}</p>}
          {sorteert && SORTERINGEN.map((s) => regel(s, SORT_LABELS[s], sort === s, null, () => (setSort(s), close())))}
        </div>
      )}
    </Popover>
  );
}

/** Een lege notitie, een vast sjabloon (Notulen, Briefing, Brainstorm) of een eigen sjabloon. */
function NieuwKnop({ ui }: { ui: NotesUi }) {
  const { create, createFromTemplate, gedeeldeLijst, schema } = ui;
  const eigen = gedeeldeLijst ? [] : (schema.templates ?? []);
  return (
    <Popover label={t("notities2.nieuwKiezen")} trigger={<><Plus aria-hidden /> {t("notities2.nieuw")} <ChevronDown aria-hidden className="nt-pijl" /></>} triggerClassName="btn small nt-nieuw" width={250}>
      {(close) => (
        <div className="menu">
          <button type="button" className="menu-item" onClick={() => (close(), void create("", "title"))}>
            <SquarePen aria-hidden /> <span className="menu-label">{t("notities2.leeg")}</span> <kbd aria-hidden>N</kbd>
          </button>
          {NOTITIE_SJABLONEN.map((s) => (
            <button key={s} type="button" className="menu-item" onClick={() => (close(), void createFromTemplate(s))}>
              <FileText aria-hidden /> <span className="menu-label">{sjabloonNaam(s)}</span>
            </button>
          ))}
          {eigen.length > 0 && <p className="menu-heading">{t("notities2.eigenSjablonen")}</p>}
          {eigen.map((s) => (
            <button key={s.id} type="button" className="menu-item" onClick={() => (close(), void createFromTemplate(s.id))}>
              <LayoutTemplate aria-hidden /> <span className="menu-label">{s.name}</span>
            </button>
          ))}
          {!eigen.length && !gedeeldeLijst && <p className="muted pop-note nt-tip">{t("notities2.sjabloonTip")}</p>}
        </div>
      )}
    </Popover>
  );
}

/** Zoeken in de titel en de hele tekst van alles wat op dit scherm staat, met een filter op label en collega. */
function ZoekVeld({ ui }: { ui: NotesUi }) {
  const { labelOptions, move, opScherm, query, searchRef, setQuery, setZoekFilter, visibleItems, zoek, zoekFilter } = ui;
  // Getypt terwijl de eerste pagina nog laadde? Gebruik die tekst ook.
  const [begin] = useState(query);
  useEffect(() => {
    if (searchRef.current?.value && !begin) setQuery(searchRef.current.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen bij het laden
  }, []);
  const mensen = new Map<string, string>();
  for (const i of opScherm) for (const p of [i.owner, ...(i.sharedPeople ?? [])]) if (p?.id) mensen.set(p.id, p.name);
  const wis = () => {
    setQuery("");
    setZoekFilter({ label: null, collega: null });
  };
  const zoekt = Boolean(query.trim());
  return (
    <>
      <label className="tt-search">
        <Search aria-hidden className="tt-add-icon" />
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
          ref={searchRef}
          className="tt-input"
          type="text"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              wis();
              e.currentTarget.blur();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              move(1);
            }
          }}
          placeholder={t("notities2.zoeken")}
          aria-label={t("notities2.zoeken")}
          aria-keyshortcuts="/"
        />
        {query ? (
          <button type="button" className="icon-btn" aria-label={t("notities2.zoekWissen")} title={t("notities2.zoekWissen")} onClick={() => (wis(), searchRef.current?.focus())}>
            <X aria-hidden />
          </button>
        ) : (
          <kbd aria-hidden>/</kbd>
        )}
      </label>
      {zoekt && (
        <div className="nt-filters">
          {labelOptions.length > 0 && (
            <span className="tt-chip-select">
              <select aria-label={t("notities2.filterLabel")} value={zoekFilter.label ?? ""} onChange={(e) => setZoekFilter({ ...zoekFilter, label: e.target.value || null })}>
                <option value="">{t("notities2.elkLabel")}</option>
                {labelOptions.map((l) => <option key={l.id} value={l.id}>#{l.name}</option>)}
              </select>
            </span>
          )}
          {mensen.size > 0 && (
            <span className="tt-chip-select">
              <select aria-label={t("notities2.filterCollega")} value={zoekFilter.collega ?? ""} onChange={(e) => setZoekFilter({ ...zoekFilter, collega: e.target.value || null })}>
                <option value="">{t("notities2.elkeCollega")}</option>
                {[...mensen].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </span>
          )}
          <span className="muted nt-aantal" role="status">
            {zoek.status === "bezig" ? t("notities2.zoekt") : visibleItems.length ? t(visibleItems.length === 1 ? "notities2.gevonden1" : "notities2.gevonden", { n: visibleItems.length }) : ""}
          </span>
        </div>
      )}
      {zoekt && zoek.status === "fout" && (
        <p className="muted nt-zoekfout" role="alert">
          {t("notities2.zoekFout")}{" "}
          <button type="button" className="btn ghost small" onClick={zoek.opnieuw}>{t("notities2.opnieuw")}</button>
        </p>
      )}
    </>
  );
}

function NietGevonden({ ui }: { ui: NotesUi }) {
  const { query, setZoekFilter, zoek, zoekFilter } = ui;
  const gefilterd = Boolean(zoekFilter.label || zoekFilter.collega);
  // Lukte zoeken op de server niet, dan weten we niet of het er is: de melding daarover staat al boven de lijst.
  if (zoek.status === "fout") return null;
  return (
    <>
      {t(gefilterd ? "notities2.nietGevondenFilter" : "notities2.nietGevonden", { q: query.trim() })}
      {gefilterd && (
        <button type="button" className="btn small tt-empty-next" onClick={() => setZoekFilter({ label: null, collega: null })}>
          {t("notities2.filterWeg")}
        </button>
      )}
    </>
  );
}
