"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, BellRing, ChevronDown, ChevronLeft, Copy, Crown, History, ListChecks, MoreHorizontal, ShieldOff, Trash2, UserPlus, UsersRound } from "lucide-react";
import { duplicatePageAction, trashPageAction, boardOwnerCandidatesAction, startBoardChecklistAction, keepBoardAction, setBoardApiBlockedAction, setBoardArchivedAction, setBoardFollowAction, setBoardOwnerAction } from "@/app/actions";
import { SharePanel } from "@/components/ShareMenu";
import type { PageSharePreview } from "@/lib/access";
import type { BoardFollowLevel } from "@/lib/follows";
import type { BoardOwnerInfo } from "@/lib/board-owner";
import type { BoardChecklist } from "@/lib/board-checklist";
import { ChecklistChip } from "./BoardChecklist";
import { STALE_DAYS } from "@/lib/board-owner-model";
import { Popover } from "@/components/database/Popover";
import { TitleEditor } from "@/components/TitleEditor";
import { FavoriteButton } from "@/components/PageToggles";
import { MovePanel } from "@/components/MovePanel";
import { TrashPageButton } from "@/components/PageUndo";
import { opslaan } from "@/components/opslaan";
import { offerUndo } from "@/components/UndoLayer";
import { pageDuplicateStep } from "@/lib/undo-steps";
import { t } from "@/lib/teksten";
import { AvatarFace } from "@/components/Avatar";
import { initials } from "./BoardView";
import { BoardSwitcher } from "./BoardSwitcher";
import { rememberBoard } from "@/lib/recent-boards";

/**
 * De titelregel van een bord, zoals in Monday: de naam met een pijltje (wie de eigenaar is), een ster voor favoriet,
 * en rechts Geschiedenis van dit bord, wie er toegang heeft met Delen, en ⋯ voor wat je zelden nodig hebt (dupliceren, meldingen,
 * verplaatsen, archiveren, API, prullenbak). Een gearchiveerd of stil bord krijgt er een balk boven (R40).
 */

export interface BoardHeaderProps {
  boardId: string;
  title: string;
  editable: boolean;
  favorite: boolean;
  /** Null als het bord in de prullenbak staat. */
  owner: BoardOwnerInfo | null;
  follow: BoardFollowLevel;
  /** Alleen bij volledige toegang: wie het bord afzonderlijk kan zien. De volledige keuzelijst komt bij het openen van Delen. */
  share: PageSharePreview | null;
  /** De overstapchecklist (fase 7), als het bord er een heeft. */
  checklist?: BoardChecklist | null;
}

export function BoardHeader({
  boardId,
  title,
  editable,
  favorite,
  owner,
  follow: initialFollow,
  share: sharing,
  checklist: initialChecklist,
  onActivity,
  onArchive,
  archivedCount = 0,
  onAutomations,
}: BoardHeaderProps & { onActivity: () => void; onAutomations: () => void; onArchive?: () => void; archivedCount?: number }) {
  const [info, setInfo] = useState(owner);
  const [checklist, setChecklist] = useState(initialChecklist ?? null);
  useEffect(() => setChecklist(initialChecklist ?? null), [initialChecklist]);
  const [follow, setFollow] = useState(initialFollow);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rij = useRef<Promise<unknown>>(Promise.resolve()) as React.RefObject<Promise<Awaited<ReturnType<typeof keepBoardAction>>>>;
  useEffect(() => setInfo(owner), [owner]);
  // Voor "Recente borden" in Ctrl+K.
  useEffect(() => rememberBoard(boardId, title), [boardId, title]);

  /** Meteen zichtbaar (`alvast`); de server maakt het af. Mislukt het, dan staat het er weer zoals het was. */
  const run = (alvast: Partial<BoardOwnerInfo>, actie: () => Promise<{ ok: true; info: BoardOwnerInfo } | { ok: false; error: string }>) => {
    const voor = info;
    setError(null);
    void opslaan({
      key: `bord:${boardId}:${Object.keys(alvast)[0]}`,
      apply: () => setInfo((cur) => cur && { ...cur, ...alvast }),
      // Na elkaar, zodat een ouder antwoord een nieuwere keuze niet overschrijft.
      send: () => (rij.current = rij.current.then(actie, actie)),
      failure: (r) => !r.ok && r.error,
      commit: (r) => r.ok && setInfo((cur) => cur && { ...cur, ...Object.fromEntries(Object.keys(alvast).map((k) => [k, r.info[k as keyof BoardOwnerInfo]])) }),
      revert: () => setInfo((cur) => cur && voor && { ...cur, ...Object.fromEntries(Object.keys(alvast).map((k) => [k, voor[k as keyof BoardOwnerInfo]])) }),
    });
  };
  const archiveer = (aan: boolean) => run({ archivedAt: aan ? new Date().toISOString() : null, archivedByName: null, stale: false }, () => setBoardArchivedAction(boardId, aan));
  const days = info ? Math.floor((Date.now() - new Date(info.lastActivity).getTime()) / 86_400_000) : 0;

  return (
    <div className="mb-head">
      {info?.archivedAt && (
        <div className="banner admin" role="status">
          <Archive aria-hidden />
          <span>{t("bord.isGearchiveerd", { door: info.archivedByName ? ` door ${info.archivedByName}` : "" })}</span>
          {info.canManage && (
            <button type="button" className="btn" style={{ marginLeft: "auto" }} onClick={() => archiveer(false)}>
              <ArchiveRestore aria-hidden /> {t("bord.terugzetten")}
            </button>
          )}
        </div>
      )}
      {info?.stale && info.canManage && !info.archivedAt && (
        <div className="banner info" role="status">
          <Archive aria-hidden />
          <span>{t("bord.stil", { dagen: days })}</span>
          <span className="board-owner-actions">
            <button type="button" className="btn" onClick={() => archiveer(true)}>{t("bord.archiveren")}</button>
            <button type="button" className="btn ghost" onClick={() => run({ stale: false }, () => keepBoardAction(boardId))}>{t("bord.nogInGebruik")}</button>
          </span>
        </div>
      )}

      <div className="mb-head-line">
        <div className="mb-head-title">
          <TitleEditor pageId={boardId} initial={title} editable={editable} className="mb-title" autoSize />
          {info && (
            <Popover label={t("bordkop.info")} triggerClassName="icon-btn mb-head-chevron" width={320} onClose={() => setError(null)} trigger={<ChevronDown aria-hidden />}>
              {() => <InfoPanel boardId={boardId} info={info} pick={(ownerId, ownerName) => run({ ownerId, ownerName, isOwner: false }, () => setBoardOwnerAction(boardId, ownerId))} />}
            </Popover>
          )}
          <FavoriteButton pageId={boardId} initial={favorite} compact />
          <BoardSwitcher boardId={boardId} />
          {checklist && !checklist.closed && checklist.canManage && !info?.archivedAt && (
            <ChecklistChip boardId={boardId} checklist={checklist} onChange={setChecklist} onAutomations={onAutomations} />
          )}
          {info && (info.apiBlocked || info.apiBlockedInherited) && (
            <span className="mb-head-flag" title={info.apiBlocked ? t("api.afschermenUitleg") : t("api.afgeschermdRuimte")}>
              <ShieldOff aria-hidden /> <span className="lbl">{t("api.afgeschermdBord")}</span>
            </span>
          )}
        </div>

        <div className="mb-head-actions">
          <button type="button" className="btn ghost small" onClick={onActivity} title={t("activiteit.bordTitel")}>
            <History aria-hidden /> <span className="lbl">{t("activiteit.bordTitel")}</span>
          </button>
          {onArchive && (
            <button type="button" className="btn ghost small" onClick={onArchive} title={t("archief.knopUitleg")}>
              <Archive aria-hidden /> <span className="lbl">{t("archief.titel")}</span>
              {archivedCount > 0 && <span className="mb-count" aria-label={t("archief.aantal", { n: archivedCount })}>{archivedCount}</span>}
            </button>
          )}
          {sharing && (
            <Popover
              label={t("bordkop.delen")}
              triggerClassName="mb-share-trigger"
              width={360}
              commando="pagina.delen"
              trigger={
                <>
                  {sharing.count > 0 && (
                    <span className="mb-faces" aria-hidden>
                      {sharing.teamGrants.map((g) => <span key={g.name} className="mb-avatar small team" title={g.name}>{g.icon || <UsersRound />}</span>)}
                      {sharing.grants.map((g) => <span key={g.userId} className="mb-avatar small" title={g.name}><AvatarFace userId={g.userId}>{initials(g.name)}</AvatarFace></span>)}
                      {sharing.userCount > sharing.grants.length && <span className="mb-avatar small more">+{sharing.userCount - sharing.grants.length}</span>}
                    </span>
                  )}
                  <span className="btn small mb-share-btn"><UserPlus aria-hidden /> <span className="lbl">{t("bordkop.delen")}</span></span>
                </>
              }
            >
              <SharePanel pageId={boardId} empty={t("bordkop.nietGedeeld")} />
            </Popover>
          )}
          <Popover label={t("bordkop.meer")} triggerClassName="icon-btn" width={330} trigger={<MoreHorizontal aria-hidden />}>
            {(close) => (
              <MoreMenu
                boardId={boardId}
                info={info}
                follow={follow}
                busy={busy}
                close={close}
                setFollow={(next) => {
                  const prev = follow;
                  setFollow(next);
                  void setBoardFollowAction(boardId, next).then((r) => {
                    if (!r.ok) {
                      setFollow(prev);
                      setError(r.error);
                    }
                  });
                }}
                archive={() => (close(), archiveer(true))}
                setApi={(blocked) => run({ apiBlocked: blocked }, () => setBoardApiBlockedAction(boardId, blocked))}
                canTrash={Boolean(sharing)}
                title={title}
                checklistOpen={Boolean(checklist && !checklist.closed)}
                startChecklist={() => {
                  if (busy) return;
                  setBusy(true);
                  void startBoardChecklistAction(boardId)
                    .then((r) => {
                      if (r.ok) {
                        setChecklist(r.checklist);
                        close();
                      } else setError(r.error);
                    })
                    .finally(() => setBusy(false));
                }}
              />
            )}
          </Popover>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** Het pijltje naast de naam: wie de eigenaar is, en (met volledige toegang) een ander kiezen. */
function InfoPanel({ boardId, info, pick }: { boardId: string; info: BoardOwnerInfo; pick: (id: string, name: string) => void }) {
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    if (info.canManage) void boardOwnerCandidatesAction(boardId).then((r) => r.ok && setPeople(r.people));
  }, [boardId, info.canManage]);
  return (
    <div className="board-owner-panel">
      <p className="mb-info-owner">
        <Crown aria-hidden /> {t("bord.eigenaar")}: <b>{info.isOwner ? t("bordkop.jij") : info.ownerName}</b>
      </p>
      {info.canManage && (
        <label>
          <span>{t("bord.eigenaarWijzigen")}</span>
          <select value={info.ownerId} disabled={!people} onChange={(e) => pick(e.target.value, people?.find((p) => p.id === e.target.value)?.name ?? "")}>
            {(!people || !people.some((p) => p.id === info.ownerId)) && <option value={info.ownerId}>{info.ownerName}</option>}
            {people?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <p className="muted small">{t("bord.eigenaarUitleg", { dagen: STALE_DAYS })}</p>
    </div>
  );
}

/** ⋯ naast Delen: alles wat je zelden nodig hebt. */
function MoreMenu({
  boardId,
  title,
  info,
  follow,
  busy,
  close,
  setFollow,
  archive,
  setApi,
  canTrash,
  checklistOpen,
  startChecklist,
}: {
  boardId: string;
  title: string;
  info: BoardOwnerInfo | null;
  follow: BoardFollowLevel;
  busy: boolean;
  close: () => void;
  setFollow: (l: BoardFollowLevel) => void;
  archive: () => void;
  setApi: (blocked: boolean) => void;
  canTrash: boolean;
  checklistOpen: boolean;
  startChecklist: () => void;
}) {
  const [mode, setMode] = useState<"menu" | "duplicate">("menu");
  if (mode === "duplicate")
    return (
      <div>
        <button type="button" className="menu-item" onClick={() => setMode("menu")}>
          <ChevronLeft aria-hidden /> {t("bordkop.terug")}
        </button>
        <DuplicatePanel boardId={boardId} canManage={Boolean(info?.canManage)} close={close} />
      </div>
    );
  return (
    <div className="menu mb-more">
      {info && (
        <button type="button" className="menu-item" onClick={() => setMode("duplicate")}>
          <Copy aria-hidden /> {t("dupliceren.knop")}…
        </button>
      )}
      {info && (
        <label className="menu-item mb-more-follow" title={t(`bord.volgen.${follow}.uitleg`)}>
          <BellRing aria-hidden />
          <span className="sr-only">{t("bord.volgen")}</span>
          <select value={follow} onChange={(e) => setFollow(e.target.value as BoardFollowLevel)}>
            {(["all", "mentions", "none"] as const).map((l) => <option key={l} value={l}>{t(`bord.volgen.${l}`)}</option>)}
          </select>
        </label>
      )}
      {canTrash && <MovePanel pageId={boardId} title={title} />}
      {info?.canManage && !info.archivedAt && (
        <button type="button" className="menu-item" onClick={archive} title={t("bord.archiverenUitleg")}>
          <Archive aria-hidden /> {t("bord.archiveren")}
        </button>
      )}
      {info?.canManage && !info.archivedAt && !checklistOpen && (
        <button type="button" className={"menu-item" + (busy ? " is-pending" : "")} aria-busy={busy || undefined} onClick={startChecklist} title={t("overstap.startenUitleg")}>
          <ListChecks aria-hidden /> {t("overstap.starten")}
        </button>
      )}
      {info?.canManage && (
        <label className="menu-item mb-more-check" title={info.apiBlockedInherited && !info.apiBlocked ? t("api.afgeschermdRuimte") : t("api.afschermenUitleg")}>
          <input type="checkbox" checked={info.apiBlocked} onChange={(e) => setApi(e.target.checked)} />
          <span>{t("api.afschermen")}</span>
        </label>
      )}
      {canTrash && (
        <TrashPageButton pageId={boardId} title={title} className="menu-item danger">
          <Trash2 aria-hidden /> {t("bordkop.prullenbak")}
        </TrashPageButton>
      )}
    </div>
  );
}

/** Bord dupliceren (plan 4.9): met of zonder items, automatiseringen en (met volledige toegang) de rechten. */
function DuplicatePanel({ boardId, canManage, close }: { boardId: string; canManage: boolean; close: () => void }) {
  const router = useRouter();
  const [rows, setRows] = useState(true);
  const [automations, setAutomations] = useState(true);
  const [permissions, setPermissions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await duplicatePageAction(boardId, { rows, automations, permissions }).catch(() => ({ ok: false as const, error: t("dupliceren.mislukt") }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    close();
    const copy = `/p/${r.id}`;
    // Ongedaan maken (F3): de kopie naar de prullenbak, en terug naar dit bord als je nog op de kopie staat.
    offerUndo(
      r.inPrivateSpace ? t("dupliceren.klaarPrive", { titel: r.title }) : t("dupliceren.klaar", { titel: r.title }),
      pageDuplicateStep({ id: r.id, title: r.title }, {
        trash: trashPageAction,
        after: () => (window.location.pathname === copy ? router.push(`/p/${boardId}`) : router.refresh()),
      }),
    );
    router.push(copy);
  };
  return (
    <div className="board-owner-panel duplicate-panel">
      <p className="muted small">{t("dupliceren.uitleg")}</p>
      <label className="setting">
        <input type="checkbox" checked={rows} onChange={(e) => setRows(e.target.checked)} />
        <span>
          <b>{t("dupliceren.items")}</b>
          <span className="muted small">{t("dupliceren.itemsUitleg")}</span>
        </span>
      </label>
      <label className="setting">
        <input type="checkbox" checked={automations} onChange={(e) => setAutomations(e.target.checked)} />
        <span>
          <b>{t("dupliceren.automatiseringen")}</b>
          <span className="muted small">{t("dupliceren.automatiseringenUitleg")}</span>
        </span>
      </label>
      <label className="setting">
        <input type="checkbox" checked={permissions} disabled={!canManage} onChange={(e) => setPermissions(e.target.checked)} />
        <span>
          <b>{t("dupliceren.rechten")}</b>
          <span className="muted small">{canManage ? t("dupliceren.rechtenUitleg") : t("dupliceren.rechtenNiet")}</span>
        </span>
      </label>
      <button type="button" className={"btn primary" + (busy ? " is-pending" : "")} aria-busy={busy || undefined} onClick={() => void go()}>
        <Copy aria-hidden /> {busy ? t("dupliceren.bezig") : t("dupliceren.knop")}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
