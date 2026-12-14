"use client";

import { WorkspaceLink } from "@/components/Preload";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChevronRight, Folder, Kanban, LayoutDashboard, Search } from "lucide-react";
import { countBoards, filterBoardTree, foldersAbove, type BoardNavGroup, type BoardNode } from "@/lib/board-nav-model";
import { useLiveTitles } from "@/lib/live-titles";
import { t } from "@/lib/teksten";

/**
 * Borden in de zijbalk (zoals de werkruimtes in Monday): klik op Borden voor het overzicht, of klap de lijst open en
 * spring direct naar een ander bord. Per ruimte, met pagina's als mappen. Wat je dichtklapt, onthoudt de browser.
 * Het bord dat open staat is gemarkeerd, en de mappen erboven gaan open als je ernaartoe gaat.
 */

const KEY = "homebase:bordenlijst";
const DEFAULT = JSON.stringify({ open: true, closed: [] as string[] });
const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY) ?? DEFAULT;
  } catch {
    return DEFAULT;
  }
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === KEY && l();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
};
function write(state: { open: boolean; closed: string[] }) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* privévenster zonder opslag: dan alleen voor nu */
  }
  for (const l of listeners) l();
}

/** Vanaf zoveel borden staat er een zoekveld boven de lijst. */
const SEARCH_FROM = 12;

export function BoardNav({ groups }: { groups: BoardNavGroup[] }) {
  const pathname = usePathname();
  const title = useLiveTitles();
  const raw = useSyncExternalStore(subscribe, read, () => DEFAULT);
  const state = useMemo(() => {
    try {
      const s = JSON.parse(raw) as { open?: boolean; closed?: string[] };
      return { open: s.open !== false, closed: new Set(s.closed ?? []) };
    } catch {
      return { open: true, closed: new Set<string>() };
    }
  }, [raw]);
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
  // Eén keer bij het openen van een bord; daarna kun je de map gewoon weer dichtklappen.
  useEffect(() => {
    if ([...forced].some((id) => state.closed.has(id))) write({ open: state.open, closed: [...state.closed].filter((id) => !forced.has(id)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen als je naar een ander bord gaat
  }, [forced]);
  const filtering = query.trim().length > 0;
  const isOpen = (id: string) => filtering || !state.closed.has(id);
  const toggle = (id: string) => {
    const closed = new Set(state.closed);
    if (isOpen(id)) closed.add(id);
    else closed.delete(id);
    write({ open: state.open, closed: [...closed] });
  };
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
            aria-expanded={state.open}
            aria-controls="board-nav-list"
            aria-label={state.open ? t("bordenlijst.verbergen") : t("bordenlijst.tonen")}
            title={state.open ? t("bordenlijst.verbergen") : t("bordenlijst.tonen")}
            onClick={() => write({ open: !state.open, closed: [...state.closed] })}
          >
            <ChevronRight aria-hidden />
          </button>
        )}
      </div>
      {state.open && total > 0 && (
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
