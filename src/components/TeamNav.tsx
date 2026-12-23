"use client";

import { ChevronRight, FileText, Kanban, LayoutDashboard, Plus, Search, Star, Table2, Users } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { zetTeamVastAction } from "@/app/actions";
import { zoekInTeamBoom } from "@/lib/board-nav-model";
import { useLiveTitles } from "@/lib/live-titles";
import { t } from "@/lib/teksten";
import { verdeelTeam, verdeelTeams } from "@/lib/zijbalk-kort";
import type { ZijbalkGebruik } from "@/lib/zijbalk-gebruik";
import { SEARCH_FROM } from "./BoardNav";
import { LabsLabel, LabsRegel } from "./Labs";
import { NewPageButton } from "./NewPageButton";
import { PageTree, type TreeItem } from "./PageTree";
import { TeamNaam } from "./TeamNaam";
import { WorkspaceLink } from "./Preload";
import { showToast } from "./Toast";
import { BEGIN_LIJST, kiesNotitielijst, useNotitielijst } from "./notitielijst";
import { useOpenDicht, useZijbalkStand, wijzigZijbalk } from "./zijbalk-stand";

/**
 * De zijbalk per team (Labs `zijbalk-per-team`, besluit 33): per team één sectie met eerst de borden in hun mappen en
 * dan de pagina's. In één team is de naam een rustige kop zonder inklapknop; in meer teams klapt elke kop in, en het
 * team van de open pagina klapt vanzelf open. Dezelfde regels, iconen en maten als de gewone zijbalk.
 *
 * Ook met veel teams en borden blijft hij kort: favorieten en wat je gebruikt staan er, de rest zit achter "Nog 15"
 * (src/lib/zijbalk-kort.ts). Zoeken vindt altijd alles.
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

/** Op tijd genoeg om er een bezoek van te maken, laat genoeg om doorklikken niet mee te tellen. */
const BEZOEK_NA_MS = 1500;

export function TeamNav({ teams, prive, favoriteIds, stand: begin, gebruik, noteer }: {
  teams: TeamSectie[];
  prive: TeamSectie | null;
  favoriteIds: string[];
  stand: string;
  gebruik: ZijbalkGebruik;
  /** Bezoeken onthouden. Niet als een beheerder als iemand anders kijkt. */
  noteer: boolean;
}) {
  const pathname = usePathname();
  const title = useLiveTitles();
  const stand = useZijbalkStand(begin);
  const [query, setQuery] = useState("");
  const zoekt = query.trim().length > 0;
  const [, start] = useTransition();
  const [vast, zetVast] = useOptimistic(gebruik.vasteTeams);
  /** Welke "Nog …" openstaan: een team, of "teams". Alleen tot je de pagina opnieuw laadt, dan is het weer kort. */
  const [uitgeklapt, setUitgeklapt] = useState<readonly string[]>([]);

  const secties = useMemo(() => (prive ? [...teams, prive] : teams), [teams, prive]);
  const inklapbaar = teams.length > 1;
  const activeId = /^\/p\/([0-9a-f-]{36})/.exec(pathname)?.[1] ?? null;
  const vanActief = activeId ? secties.find((s) => s.items.some((i) => i.id === activeId))?.id : undefined;
  const boven = useMemo(() => new Set(vanActief ? [vanActief] : []), [vanActief]);
  const { isOpen, zet } = useOpenDicht(stand, boven, activeId, () => true);

  // Welke regels er staan, ligt vast vanaf het laden: er komt hooguit bij wat je opent, er verdwijnt niets onder je hand.
  const [bezocht] = useState(gebruik.bezocht);
  const [stond] = useState(() => secties.flatMap((s) => verdeelTeam(s.items, { favorieten: favoriteIds, bezocht: gebruik.bezocht, open: [] }).boven.map((i) => i.id)));
  const [geopend, setGeopend] = useState<readonly string[]>([]);
  if (activeId && !geopend.includes(activeId)) setGeopend([...geopend, activeId]);
  useEffect(() => {
    if (!activeId || !noteer) return;
    const na = setTimeout(() => {
      fetch("/api/bezoek", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pageId: activeId }), keepalive: true }).catch(() => {});
    }, BEZOEK_NA_MS);
    return () => clearTimeout(na);
  }, [activeId, noteer]);

  const nieuw = useMemo(() => new Set(gebruik.nieuw.filter((id) => !geopend.includes(id))), [gebruik.nieuw, geopend]);
  const verdeeld = useMemo(
    () => new Map(secties.map((s) => {
      const v = verdeelTeam(s.items, { favorieten: favoriteIds, bezocht, open: [...stond, ...geopend] });
      return [s.id, { ...v, ouders: new Map(s.items.map((i) => [i.id, i.parentId])) }];
    })),
    [secties, favoriteIds, bezocht, stond, geopend],
  );
  const teamsOpen = useMemo(() => secties.filter((s) => s.items.some((i) => geopend.includes(i.id)) || pathname === `/ruimte/${s.id}`).map((s) => s.id), [secties, geopend, pathname]);
  const rij = useMemo(() => verdeelTeams(teams, vast, teamsOpen), [teams, vast, teamsOpen]);

  const aantal = useMemo(() => secties.reduce((n, s) => n + s.items.length, 0), [secties]);
  const gevonden = zoekt
    ? secties.map((s) => ({ ...s, items: zoekInTeamBoom(s.items.map((i) => ({ ...i, title: title(i.id, i.title) })), query) })).filter((s) => s.items.length > 0)
    : null;

  const klap = (id: string) => setUitgeklapt((u) => (u.includes(id) ? u.filter((x) => x !== id) : [...u, id]));
  const zetTeam = (s: TeamSectie, aan: boolean) =>
    start(async () => {
      zetVast((nu) => (aan ? [...nu.filter((x) => x !== s.id), s.id] : nu.filter((x) => x !== s.id)));
      const r = await zetTeamVastAction(s.id, aan);
      if (!r.ok) showToast(r.error, { error: true });
    });

  const sectie = (s: TeamSectie) => {
    const eigen = s.id === prive?.id;
    const open = !inklapbaar || zoekt || isOpen(s.id, "map");
    const v = verdeeld.get(s.id);
    const isVast = vast.includes(s.id);
    const boom = { canManage: s.canManage, favoriteIds, stand: begin, sterren: true, ouders: v?.ouders };
    const verborgen = v && !zoekt ? v : null;
    const nieuwHier = verborgen ? metNieuws(verborgen.rest, nieuw) : null;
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
            {!eigen && inklapbaar && (
              <button
                type="button"
                className="add-btn team-ster"
                aria-pressed={isVast}
                aria-label={t(isVast ? "zijbalk.maakLos" : "zijbalk.zetVast", { team: s.name })}
                title={t(isVast ? "zijbalk.maakLosKort" : "zijbalk.zetVastKort")}
                onClick={() => zetTeam(s, !isVast)}
              >
                <Star aria-hidden />
              </button>
            )}
            {s.canEdit && (
              <NewPageButton spaceId={s.id} className="add-btn" aria-label={eigen ? t("zijbalk.nieuwPrive") : t("zijbalk.nieuwIn", { team: s.name })} title={t("zijbalk.nieuwKort")}><Plus aria-hidden /></NewPageButton>
            )}
          </span>
        </h4>
        {open && (
          <div id={`team-${s.id}`}>
            <PageTree
              {...boom}
              items={verborgen ? verborgen.boven : s.items}
              spaceId={s.id}
              canAdd={s.canEdit}
              leeg={t(eigen ? "paginaboom.leeg" : "zijbalk.teamLeeg")}
              allesOpen={zoekt}
            />
            {verborgen && nieuwHier && verborgen.aantal > 0 && (
              <>
                <Meer
                  open={uitgeklapt.includes(s.id)}
                  klap={() => klap(s.id)}
                  id={`meer-${s.id}`}
                  uitleg={t("zijbalk.nogUitleg", { n: verborgen.aantal, team: s.name })}
                  tekst={nieuwHier.aantal ? t("zijbalk.nogNieuw", { n: verborgen.aantal, nieuw: nieuwHier.aantal }) : t("zijbalk.nog", { n: verborgen.aantal })}
                />
                {uitgeklapt.includes(s.id) && (
                  <div id={`meer-${s.id}`}><PageTree {...boom} items={verborgen.rest} canAdd={s.canEdit} nieuw={nieuwHier.wortels} /></div>
                )}
              </>
            )}
          </div>
        )}
      </section>
    );
  };

  const nieuwInRest = rij.rest.reduce((n, s) => n + s.items.filter((i) => nieuw.has(i.id)).length, 0);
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
            placeholder={t("zijbalk.zoeken")}
            aria-label={t("zijbalk.zoeken")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          />
        </label>
      )}
      {gevonden ? (
        <>
          {gevonden.length === 0 && <p className="board-nav-empty">{t("zijbalk.niets")}</p>}
          {gevonden.map(sectie)}
        </>
      ) : (
        <>
          {rij.boven.map(sectie)}
          {rij.rest.length > 0 && (
            <div className="side-section team-nav-meer">
              <Meer
                open={uitgeklapt.includes("teams")}
                klap={() => klap("teams")}
                id="meer-teams"
                tekst={nieuwInRest ? t("zijbalk.nogTeamsNieuw", { n: rij.rest.length, nieuw: nieuwInRest }) : t("zijbalk.nogTeams", { n: rij.rest.length })}
              />
            </div>
          )}
          {uitgeklapt.includes("teams") && rij.rest.map(sectie)}
          {prive && sectie(prive)}
        </>
      )}
    </>
  );
}

/** "Nog 15": blijft op zijn plek staan als je hem openklapt, dus wat erboven staat verschuift niet. */
function Meer({ open, klap, id, tekst, uitleg }: { open: boolean; klap: () => void; id: string; tekst: string; uitleg?: string }) {
  return (
    <button type="button" className="side-meer" aria-expanded={open} aria-controls={open ? id : undefined} title={uitleg} onClick={klap}>
      <span className="twisty" aria-hidden><ChevronRight /></span>
      <span>{tekst}</span>
    </button>
  );
}

/** Hoeveel er nieuw is in deze regels, en achter welke bovenste regel het zit. */
function metNieuws(items: Item[], nieuw: ReadonlySet<string>) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const wortels = new Set<string>();
  let aantal = 0;
  for (const i of items) {
    if (!nieuw.has(i.id)) continue;
    aantal++;
    let w = i;
    for (let n = 0; w.parentId && byId.has(w.parentId) && n < 50; n++) w = byId.get(w.parentId)!;
    wortels.add(w.id);
    wortels.add(i.id);
  }
  return { aantal, wortels };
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
