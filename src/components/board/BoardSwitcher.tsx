"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, Kanban, Search } from "lucide-react";
import { boardSwitchList } from "@/app/actions";
import { Popover } from "@/components/database/Popover";
import { useLiveTitles } from "@/lib/live-titles";
import { t } from "@/lib/teksten";

type Group = Awaited<ReturnType<typeof boardSwitchList>>[number];

/**
 * Wisselen naar een ander bord vanuit de kop van een bord, ook als de zijbalk dicht is (klein scherm). Eerst de borden
 * in dezelfde ruimte, daarna de rest. Typen zoekt; pijltjes en Enter werken.
 */
export function BoardSwitcher({ boardId }: { boardId: string }) {
  return (
    <Popover
      label={t("bordwissel.knop")}
      triggerClassName="icon-btn mb-head-switch"
      width={320}
      trigger={<ArrowRightLeft aria-hidden />}
    >
      {(close) => <SwitchPanel boardId={boardId} close={close} />}
    </Popover>
  );
}

function SwitchPanel({ boardId, close }: { boardId: string; close: () => void }) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [query, setQuery] = useState("");
  const title = useLiveTitles();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    boardSwitchList().then(setGroups, () => setGroups([]));
  }, []);

  const shown = useMemo(() => {
    if (!groups) return [];
    const q = query.trim().toLowerCase();
    const here = groups.find((g) => g.boards.some((b) => b.id === boardId));
    const ordered = here ? [here, ...groups.filter((g) => g !== here)] : groups;
    return ordered
      .map((g) => ({
        ...g,
        label: g === here ? t("bordwissel.dezeRuimte", { ruimte: g.name }) : g.name,
        boards: g.boards.filter(
          (b) => b.id !== boardId && (!q || title(b.id, b.title).toLowerCase().includes(q) || b.path.some((p) => p.toLowerCase().includes(q)) || g.name.toLowerCase().includes(q)),
        ),
      }))
      .filter((g) => g.boards.length > 0);
  }, [groups, query, boardId, title]);

  const move = (dir: 1 | -1) => {
    const links = Array.from(list.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    if (!links.length) return;
    const i = links.indexOf(document.activeElement as HTMLAnchorElement);
    links[i < 0 ? (dir === 1 ? 0 : links.length - 1) : (i + dir + links.length) % links.length]?.focus();
  };

  return (
    <div
      className="board-switch"
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") (e.preventDefault(), move(1));
        else if (e.key === "ArrowUp") (e.preventDefault(), move(-1));
      }}
    >
      <label className="board-nav-search">
        <Search aria-hidden />
        <input
          type="search"
          autoFocus
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          placeholder={t("bordwissel.zoeken")}
          aria-label={t("bordwissel.zoeken")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              list.current?.querySelector<HTMLAnchorElement>("a")?.click();
            }
          }}
        />
      </label>
      <div ref={list} className="board-switch-list">
        {groups === null && <p className="board-nav-empty">…</p>}
        {groups && shown.length === 0 && <p className="board-nav-empty">{query.trim() ? t("bordenlijst.niets") : t("bordwissel.leeg")}</p>}
        {shown.map((g) => (
          <div key={g.key} className="board-switch-group">
            <p className="board-switch-head">
              {g.icon && <span aria-hidden>{g.icon} </span>}
              {g.label}
            </p>
            {g.boards.map((b) => (
              <Link key={b.id} href={`/p/${b.id}`} className="board-switch-item" onClick={() => close()}>
                {b.icon ? <span className="page-emoji" aria-hidden>{b.icon}</span> : <Kanban aria-hidden />}
                <span className="board-switch-title">{title(b.id, b.title) || t("bordenlijst.naamloos")}</span>
                {b.path.length > 0 && <span className="board-switch-path">{b.path.join(" › ")}</span>}
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
