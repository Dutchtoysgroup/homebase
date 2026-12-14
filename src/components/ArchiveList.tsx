"use client";

import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Kanban, Search } from "lucide-react";
import { restoreArchivedRowAction, setBoardArchivedAction, setGroupArchivedAction } from "@/app/actions";
import { WorkspaceLink } from "@/components/Preload";
import { showToast } from "@/components/Toast";
import type { ArchiveBoard, ArchivedBoardSummary } from "@/lib/archive-list";
import type { ArchivedGroup, ArchivedItem } from "@/lib/databases";
import { t } from "@/lib/teksten";

const day = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Amsterdam" });

/**
 * Het archief (1.60), zoals in Monday: wat je archiveert verdwijnt van het bord en staat hier, met Terugzetten. Wordt
 * gebruikt in het venster Archief van een bord (single) en op de pagina Archief (alle borden en gearchiveerde borden).
 */
export function ArchiveList({
  boards: initial,
  archivedBoards: initialBoards = [],
  single = false,
  onChanged,
}: {
  boards: ArchiveBoard[];
  archivedBoards?: ArchivedBoardSummary[];
  single?: boolean;
  onChanged?: () => void;
}) {
  const [boards, setBoards] = useState(initial);
  const [archivedBoards, setArchivedBoards] = useState(initialBoards);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const needle = q.trim().toLocaleLowerCase("nl");

  const shown = useMemo(() => {
    if (!needle) return boards;
    const hit = (s: string) => s.toLocaleLowerCase("nl").includes(needle);
    return boards
      .map((b) => {
        if (hit(b.title)) return b;
        const groups = b.groups
          .map((g) => (hit(g.name) && !g.bin ? g : { ...g, items: g.items.filter((i) => hit(i.title)) }))
          .filter((g) => g.items.length || (!g.bin && hit(g.name)));
        return { ...b, groups };
      })
      .filter((b) => b.groups.length);
  }, [boards, needle]);
  const shownBoards = needle ? archivedBoards.filter((b) => b.title.toLocaleLowerCase("nl").includes(needle)) : archivedBoards;

  const dropItem = (boardId: string, itemId: string) =>
    setBoards((cur) => cur.map((b) => (b.id !== boardId ? b : { ...b, groups: b.groups.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== itemId) })) })));

  const restoreItem = async (board: ArchiveBoard, item: ArchivedItem) => {
    setBusy(item.id);
    const r = await restoreArchivedRowAction(item.id, item.from?.id ?? null);
    setBusy(null);
    if (!r.ok) return showToast(r.error, { error: true });
    dropItem(board.id, item.id);
    const groupName = board.groups.flatMap((g) => g.items).find((i) => i.id === item.id)?.from?.name ?? item.from?.name;
    showToast(t("archief.teruggezet", { item: item.title || t("item.naamloos"), groep: groupName ?? "de eerste groep" }), { href: `/p/${board.id}`, linkText: board.title, success: true });
    onChanged?.();
  };

  const restoreGroup = async (board: ArchiveBoard, group: ArchivedGroup) => {
    setBusy(group.id);
    const r = await setGroupArchivedAction(board.id, group.id, false);
    setBusy(null);
    if (!r.ok) return showToast(r.error, { error: true });
    setBoards((cur) => cur.map((b) => (b.id !== board.id ? b : { ...b, groups: b.groups.filter((g) => g.id !== group.id) })).filter((b) => b.groups.length));
    showToast(t("archief.groepTeruggezet", { groep: group.name }), { href: `/p/${board.id}`, linkText: board.title, success: true });
    onChanged?.();
  };

  const restoreBoard = async (b: ArchivedBoardSummary) => {
    setBusy(b.id);
    const r = await setBoardArchivedAction(b.id, false);
    setBusy(null);
    if (!r.ok) return showToast(r.error, { error: true });
    setArchivedBoards((cur) => cur.filter((x) => x.id !== b.id));
    showToast(t("archief.bordTeruggezet", { bord: b.title }), { href: `/p/${b.id}`, linkText: t("archief.openen"), success: true });
    onChanged?.();
  };

  const total = boards.reduce((n, b) => n + b.groups.reduce((m, g) => m + g.items.length + (g.bin ? 0 : 1), 0), 0) + archivedBoards.length;

  return (
    <div className={"archive" + (single ? " is-single" : "")}>
      {total > 0 && (
        <label className="boards-search archive-search">
          <Search aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("archief.zoeken")} aria-label={t("archief.zoeken")} />
        </label>
      )}
      {total === 0 && <p className="muted archive-empty"><Archive aria-hidden /> {single ? t("archief.leegBord") : t("archief.leeg")}</p>}
      {total > 0 && !shown.length && !shownBoards.length && <p className="muted archive-empty">{t("archief.geenResultaat", { q })}</p>}

      {shown.map((b) => {
        const loose = b.groups.filter((g) => g.bin).flatMap((g) => g.items);
        const archivedGroups = b.groups.filter((g) => !g.bin);
        return (
          <section key={b.id} className="archive-board" aria-label={b.title}>
            {!single && (
              <h2 className="archive-board-title">
                <Kanban aria-hidden />
                <WorkspaceLink board href={`/p/${b.id}`}>{b.title}</WorkspaceLink>
                <span className="muted">{b.space}</span>
                {b.boardArchived && <span className="tag neutral">{t("archief.bordStaatInArchief")}</span>}
              </h2>
            )}
            {loose.length > 0 && (
              <ItemList board={b} items={loose} busy={busy} restore={restoreItem} heading={archivedGroups.length ? t("archief.losseItems") : null} />
            )}
            {archivedGroups.map((g) => (
              <div key={g.id} className="archive-group" style={{ ["--group-color" as string]: `var(--c-${g.color}-fg)` }}>
                <header>
                  <span className="archive-group-name">{g.name || t("item.naamloos")}</span>
                  <span className="tag neutral">{t("archief.gearchiveerdeGroep")}</span>
                  <span className="muted small">{t("archief.items", { n: g.items.length })}</span>
                  {b.canEdit && (
                    <button type="button" className="btn small" disabled={busy === g.id} onClick={() => void restoreGroup(b, g)}>
                      <ArchiveRestore aria-hidden /> {t("archief.groepTerugzetten")}
                    </button>
                  )}
                </header>
                {g.items.length > 0 && <ItemList board={b} items={g.items} busy={busy} restore={restoreItem} heading={null} />}
              </div>
            ))}
          </section>
        );
      })}

      {shownBoards.length > 0 && (
        <section className="archive-board" aria-label={t("archief.borden")}>
          <h2 className="archive-board-title"><Archive aria-hidden /> {t("archief.borden")}</h2>
          <ul className="archive-items">
            {shownBoards.map((b) => (
              <li key={b.id} className="archive-item">
                <span className="archive-item-main">
                  <WorkspaceLink board href={`/p/${b.id}`} className="archive-item-title"><Kanban aria-hidden /> {b.title}</WorkspaceLink>
                  <span className="muted small">{b.space} · {day.format(new Date(b.archivedAt))}</span>
                </span>
                <button type="button" className="btn small" disabled={busy === b.id} onClick={() => void restoreBoard(b)}>
                  <ArchiveRestore aria-hidden /> {t("archief.bordTerugzetten")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ItemList({ board, items, busy, restore, heading }: { board: ArchiveBoard; items: ArchivedItem[]; busy: string | null; restore: (b: ArchiveBoard, i: ArchivedItem) => void; heading: string | null }) {
  return (
    <>
      {heading && <h3 className="archive-subhead">{heading}</h3>}
      <ul className="archive-items">
        {items.map((i) => (
          <li key={i.id} className="archive-item">
            <span className="archive-item-main">
              <WorkspaceLink href={`/p/${i.id}`} className="archive-item-title">{i.title || t("item.naamloos")}</WorkspaceLink>
              <span className="muted small">
                {[
                  i.from ? t("archief.uitGroep", { groep: i.from.name }) : null,
                  i.archivedAt ? t("archief.op", { datum: day.format(new Date(i.archivedAt)) }) : t("archief.eerder"),
                  i.archivedBy ? t("archief.door", { naam: i.archivedBy }) : null,
                  i.subitems ? t("archief.subitems", { n: i.subitems }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            {board.canEdit && (
              <button type="button" className="btn small ghost" disabled={busy === i.id} onClick={() => restore(board, i)} title={i.from ? t("archief.terugNaar", { groep: i.from.name }) : undefined}>
                <ArchiveRestore aria-hidden /> {t("archief.terugzetten")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
