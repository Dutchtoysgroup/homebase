"use client";

import { WorkspaceLink } from "@/components/Preload";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { ChevronRight, Folder, Kanban, LayoutDashboard, Search } from "lucide-react";
import { countBoards, filterBoardTree, foldersAbove, type BoardNavGroup, type BoardNode } from "@/lib/board-nav-model";
import { useLiveTitles } from "@/lib/live-titles";
import { t } from "@/lib/teksten";
import { useOpenDicht, useZijbalkStand, wijzigZijbalk } from "./zijbalk-stand";

/**
 * Borden in de zijbalk (zoals de werkruimtes in Monday): klik op Borden voor het overzicht, of klap de lijst open en
 * spring direct naar een ander bord. Per ruimte, met pagina's als mappen. Wat je dichtklapt, staat in een
 * cookie, zodat de server het al goed tekent (NAV-9).
 * Het bord dat open staat is gemarkeerd, en de mappen erboven gaan open als je ernaartoe gaat.
 */

/** Vanaf zoveel borden staat er een zoekveld boven de lijst. */
export const SEARCH_FROM = 12;

export function BoardNav({ groups, stand: begin }: { groups: BoardNavGroup[]; /** De cookie, zoals de server hem las. */ stand: string }) {
  const pathname = usePathname();
  const title = useLiveTitles();
  const stand = useZijbalkStand(begin);
  const [query, setQuery] = useState("");

  const activeId = /^\/p\/([0-9a-f-]{36})/.exec(pathname)?.[1] ?? null;
  const total = useMemo(() => groups.reduce((n, g) => n + countBoards(g.nodes), 0), [groups]);
  // Het bord dat je opent, is zichtbaar: zijn ruimte en mappen gaan open, ook als je ze eerder dichtklapte.
  const forced = useMemo(() => {
    const ids = new Set<string>();
    if (!activeId) return ids;
    for (const g of groups) {
      const above = foldersAbove(g.nodes, activeId);
      if (above) {
        ids.add(g.key);
        for (const f of above) ids.add(f);
      }
    }
    return ids;
  }, [groups, activeId]);
  const { isOpen: staatOpen, zet } = useOpenDicht(stand, forced, activeId, () => true);
  const filtering = query.trim().length > 0;
  const isOpen = (id: string) => filtering || staatOpen(id, "map");
  const toggle = (id: string) => zet(id, "map", !isOpen(id));
  const onBoards = pathname === "/borden" || pathname.startsWith("/borden/");

  const renderNodes = (nodes: BoardNode[]) => (
    <ul className="tree">
      {nodes.map((n) => {
        const name = title(n.id, n.title) || t("bordenlijst.naamloos");
        if (n.kind === "board") {
          return (
            <li key={n.id}>
              <div className="tree-row">
                <span className="twisty empty" aria-hidden />
                <WorkspaceLink board={!n.dashboard} editor={n.dashboard} href={`/p/${n.id}`} className="side-link" aria-current={n.id === activeId ? "page" : undefined}>
                  {n.icon ? <span className="page-emoji" aria-hidden>{n.icon}</span> : n.dashboard ? <LayoutDashboard className="icon" aria-hidden /> : <Kanban className="icon" aria-hidden />}
                  <span>{name}</span>
                </WorkspaceLink>
              </div>
            </li>
          );
        }
        const open = isOpen(n.id);
        return (
          <li key={n.id}>
            <div className="tree-row">
              <button type="button" className="board-nav-folder" aria-expanded={open} onClick={() => toggle(n.id)}>
                <span className="twisty" aria-hidden><ChevronRight /></span>
                {n.icon ? <span className="page-emoji" aria-hidden>{n.icon}</span> : <Folder className="icon" aria-hidden />}
                <span>{name}</span>
              </button>
            </div>
            {open && n.children.length > 0 && renderNodes(n.children)}
          </li>
        );
      })}
    </ul>
  );

  const visible = groups.map((g) => ({ ...g, nodes: filterBoardTree(g.nodes, query) })).filter((g) => g.nodes.length > 0);
  return (
    <div className="board-nav">
      <div className="board-nav-head">
        <WorkspaceLink href="/borden" className="side-link" aria-current={onBoards ? "page" : undefined}>
          <Kanban className="icon" aria-hidden /> <span>{t("borden.titel")}</span>
        </WorkspaceLink>
        {total > 0 && (
          <button
            type="button"
            className="board-nav-toggle"
            aria-expanded={stand.borden}
            aria-controls="board-nav-list"
            aria-label={stand.borden ? t("bordenlijst.verbergen") : t("bordenlijst.tonen")}
            title={stand.borden ? t("bordenlijst.verbergen") : t("bordenlijst.tonen")}
            onClick={() => wijzigZijbalk((s) => ({ ...s, borden: !s.borden }))}
          >
            <ChevronRight aria-hidden />
          </button>
        )}
      </div>
      {stand.borden && total > 0 && (
        <div className="board-nav-list" id="board-nav-list" aria-label={t("bordenlijst.label")} role="region">
          {total >= SEARCH_FROM && (
            <label className="board-nav-search">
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
          {visible.map((g) => {
            const open = isOpen(g.key);
            // Eén groep (alleen Privé, bijvoorbeeld): geen kopje, meteen de borden.
            if (groups.length === 1) return <div key={g.key}>{renderNodes(g.nodes)}</div>;
            return (
              <div key={g.key} className="board-nav-group">
                <button type="button" className="board-nav-space" aria-expanded={open} onClick={() => toggle(g.key)}>
                  <span className="twisty" aria-hidden><ChevronRight /></span>
                  {g.icon && <span className="side-section-icon" aria-hidden>{g.icon}</span>}
                  <span>{g.name}</span>
                </button>
                {open && renderNodes(g.nodes)}
              </div>
            );
          })}
          {filtering && visible.length === 0 && <p className="board-nav-empty">{t("bordenlijst.niets")}</p>}
        </div>
      )}
    </div>
  );
}
