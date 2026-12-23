"use client";

import { ChevronRight, FileText, Kanban, LayoutDashboard, Plus, Search, Table2, Users } from "lucide-react";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { zoekInTeamBoom } from "@/lib/board-nav-model";
import { useLiveTitles } from "@/lib/live-titles";
import { t } from "@/lib/teksten";
import { SEARCH_FROM } from "./BoardNav";
import { LabsLabel, LabsRegel } from "./Labs";
import { NewPageButton } from "./NewPageButton";
import { PageTree, type TreeItem } from "./PageTree";
import { TeamNaam } from "./TeamNaam";
import { WorkspaceLink } from "./Preload";
import { BEGIN_LIJST, kiesNotitielijst, useNotitielijst } from "./notitielijst";
import { useOpenDicht, useZijbalkStand, wijzigZijbalk } from "./zijbalk-stand";

/**
 * De zijbalk per team (Labs `zijbalk-per-team`, besluit 33): per team één sectie met eerst de borden in hun mappen en
 * dan de pagina's. In één team is de naam een rustige kop zonder inklapknop; in meer teams klapt elke kop in, en het
 * team van de open pagina klapt vanzelf open. Dezelfde regels, iconen en maten als de gewone zijbalk.
 */

type Item = TreeItem & { board: boolean };
export interface TeamSectie {
  id: string;
  name: string;
  icon: string | null;
  canEdit: boolean;
  canManage: boolean;
  items: Item[];
}

const isBord = (i: Item) => i.board || Boolean(i.dashboard);

export function TeamNav({ teams, prive, favoriteIds, stand: begin }: { teams: TeamSectie[]; prive: TeamSectie | null; favoriteIds: string[]; stand: string }) {
  const pathname = usePathname();
  const title = useLiveTitles();
  const stand = useZijbalkStand(begin);
  const [query, setQuery] = useState("");
  const zoekt = query.trim().length > 0;

  const secties = useMemo(() => (prive ? [...teams, prive] : teams), [teams, prive]);
  const inklapbaar = teams.length > 1;
  const activeId = /^\/p\/([0-9a-f-]{36})/.exec(pathname)?.[1] ?? null;
  const vanActief = activeId ? secties.find((s) => s.items.some((i) => i.id === activeId))?.id : undefined;
  const boven = useMemo(() => new Set(vanActief ? [vanActief] : []), [vanActief]);
  const { isOpen, zet } = useOpenDicht(stand, boven, activeId, () => true);

  const aantal = useMemo(() => secties.reduce((n, s) => n + s.items.filter(isBord).length, 0), [secties]);
  const zichtbaar = zoekt
    ? secties.map((s) => ({ ...s, items: zoekInTeamBoom(s.items.map((i) => ({ ...i, title: title(i.id, i.title) })), query) })).filter((s) => s.items.length > 0)
    : secties;

  return (
    <>
      <p className="side-labs">{t("zijbalk.kop")} <LabsLabel flag="zijbalk-per-team" /></p>
      <LabsRegel flag="zijbalk-per-team" />
      {aantal >= SEARCH_FROM && (
        <label className="board-nav-search team-nav-search">
          <Search aria-hidden />
          <input
            type="search"
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            placeholder={t("bordenlijst.zoeken")}
            aria-label={t("bordenlijst.zoeken")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          />
        </label>
      )}
      {zoekt && zichtbaar.length === 0 && <p className="board-nav-empty">{t("bordenlijst.niets")}</p>}
      {zichtbaar.map((s) => {
        const eigen = s.id === prive?.id;
        const open = !inklapbaar || zoekt || isOpen(s.id, "map");
        return (
          <section className={"side-section team-nav" + (inklapbaar ? " kan-dicht" : "")} key={s.id}>
            <h4>
              {inklapbaar && (
                <button
                  type="button"
                  className="twisty"
                  aria-expanded={open}
                  aria-controls={`team-${s.id}`}
                  aria-label={t(open ? "zijbalk.teamDicht" : "zijbalk.teamOpen", { team: s.name })}
                  onClick={() => zet(s.id, "map", !open)}
                >
                  <ChevronRight aria-hidden />
                </button>
              )}
              {eigen ? <span className="side-section-name">{s.name}</span> : <TeamNaam id={s.id} name={s.name} icon={s.icon} />}
              <span className="side-section-tools">
                {!eigen && (
                  <WorkspaceLink href={`/ruimte/${s.id}`} className="add-btn" aria-label={t("zijbalk.teamLeden", { team: s.name })} title={t("zijbalk.teamLedenKort")}><Users aria-hidden /></WorkspaceLink>
                )}
                {s.canEdit && (
                  <NewPageButton spaceId={s.id} className="add-btn" aria-label={eigen ? t("zijbalk.nieuwPrive") : t("zijbalk.nieuwIn", { team: s.name })} title={t("zijbalk.nieuwKort")}><Plus aria-hidden /></NewPageButton>
                )}
              </span>
            </h4>
            {open && (
              <div id={`team-${s.id}`}>
                <PageTree
                  items={s.items}
                  spaceId={s.id}
                  canAdd={s.canEdit}
                  canManage={s.canManage}
                  favoriteIds={favoriteIds}
                  stand={begin}
                  leeg={t(eigen ? "paginaboom.leeg" : "zijbalk.teamLeeg")}
                  allesOpen={zoekt}
                />
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

function Soort({ item }: { item: Item }) {
  const Icon = item.board ? Kanban : item.dashboard ? LayoutDashboard : item.kind === "database" ? Table2 : FileText;
  return <Icon className="icon" aria-hidden />;
}

/** Notities, gemarkeerd als je er bent, behalve in de lijst Gedeeld: dan staat de regel eronder aan. */
export function NotitiesRegel({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const lijst = useNotitielijst();
  const hier = pathname === "/notities" || pathname.startsWith("/notities/");
  return (
    <WorkspaceLink href="/notities" className="side-link" aria-current={hier && lijst !== "shared" ? "page" : undefined}
      onClick={(e) => {
        if (lijst === "shared" && !e.ctrlKey && !e.metaKey && !e.shiftKey && kiesNotitielijst(BEGIN_LIJST)) e.preventDefault();
      }}
    >
      {children}
    </WorkspaceLink>
  );
}

/**
 * "Gedeeld met mij" als één vaste regel onder Notities (besluit 34): opent de gedeelde notities. Borden en pagina's die
 * los met je gedeeld zijn, staan niet in Notities; die zitten achter het pijltje, zodat je er met de muis bij blijft.
 */
export function GedeeldRegel({ items, stand: begin }: { items: Item[]; stand: string }) {
  const title = useLiveTitles();
  const lijst = useNotitielijst();
  const pathname = usePathname();
  const stand = useZijbalkStand(begin);
  const activeId = /^\/p\/([0-9a-f-]{36})/.exec(pathname)?.[1] ?? null;
  const actief = items.some((i) => i.id === activeId);
  const [dichtOp, setDichtOp] = useState<string | null>(null);
  const open = stand.gedeeld || (actief && dichtOp !== activeId);
  const label = t(open ? "zijbalk.gedeeldVerbergen" : "zijbalk.gedeeldTonen");
  return (
    <div className="board-nav">
      <div className="board-nav-head">
        <WorkspaceLink
          href="/notities?lijst=shared"
          className="side-link"
          aria-current={lijst === "shared" ? "page" : undefined}
          onClick={(e) => {
            if (!e.ctrlKey && !e.metaKey && !e.shiftKey && kiesNotitielijst("shared")) e.preventDefault();
          }}
        >
          <Users className="icon" aria-hidden /> <span>{t("teller.gedeeldMetMij")}</span>
        </WorkspaceLink>
        {items.length > 0 && (
          <button
            type="button"
            className="board-nav-toggle"
            aria-expanded={open}
            aria-controls="gedeeld-lijst"
            aria-label={label}
            title={label}
            onClick={() => {
              setDichtOp(open ? activeId : null);
              wijzigZijbalk((s) => ({ ...s, gedeeld: !open }));
            }}
          >
            <ChevronRight aria-hidden />
          </button>
        )}
      </div>
      {open && items.length > 0 && (
        <div className="board-nav-list" id="gedeeld-lijst">
          <ul className="tree">
            {items.map((i) => (
              <li key={i.id}>
                <div className="tree-row">
                  <span className="twisty empty" aria-hidden />
                  <WorkspaceLink board={i.board} editor={!i.board} href={`/p/${i.id}`} className="side-link" aria-current={i.id === activeId ? "page" : undefined}>
                    {i.icon ? <span className="page-emoji" aria-hidden>{i.icon}</span> : <Soort item={i} />}
                    <span>{title(i.id, i.title) || t("bordenlijst.naamloos")}</span>
                  </WorkspaceLink>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
