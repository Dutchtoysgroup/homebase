"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, BellRing, ChevronDown, ChevronLeft, Copy, Crown, History, ListChecks, MoreHorizontal, ShieldOff, Trash2, UserPlus } from "lucide-react";
import { duplicatePageAction, boardOwnerCandidatesAction, startBoardChecklistAction, keepBoardAction, setBoardApiBlockedAction, setBoardArchivedAction, setBoardFollowAction, setBoardOwnerAction, share, trash, unshare } from "@/app/actions";
import type { BoardFollowLevel } from "@/lib/follows";
import type { BoardOwnerInfo } from "@/lib/board-owner";
import type { BoardChecklist } from "@/lib/board-checklist";
import { ChecklistChip } from "./BoardChecklist";
import { STALE_DAYS } from "@/lib/board-owner-model";
import { LEVEL_LABELS, type Level } from "@/lib/permissions";
import { Popover } from "@/components/database/Popover";
import { TitleEditor } from "@/components/TitleEditor";
import { FavoriteButton } from "@/components/PageToggles";
import { MovePanel } from "@/components/MovePanel";
import { SubmitButton } from "@/components/SubmitButton";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";
import { initials } from "./BoardView";
import { BoardSwitcher } from "./BoardSwitcher";
import { rememberBoard } from "@/lib/recent-boards";

/**
 * De titelregel van een bord, zoals in Monday: de naam met een pijltje (wie de eigenaar is), een ster voor favoriet,
 * en rechts Activiteit, wie er toegang heeft met Delen, en ⋯ voor wat je zelden nodig hebt (dupliceren, meldingen,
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
  /** Alleen bij volledige toegang: wie het bord apart gedeeld heeft, en met wie je het nog kunt delen. */
  share: { grants: { userId: string; name: string; level: Level }[]; colleagues: { id: string; name: string }[] } | null;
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
  onAutomations,
}: BoardHeaderProps & { onActivity: () => void; onAutomations: () => void }) {
  const [info, setInfo] = useState(owner);
  const [checklist, setChecklist] = useState(initialChecklist ?? null);
  useEffect(() => setChecklist(initialChecklist ?? null), [initialChecklist]);
  const [follow, setFollow] = useState(initialFollow);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setInfo(owner), [owner]);
  // Voor "Recente borden" in Ctrl+K.
  useEffect(() => rememberBoard(boardId, title), [boardId, title]);

  const run = async (p: Promise<{ ok: true; info: BoardOwnerInfo } | { ok: false; error: string }>) => {
    setBusy(true);
    setError(null);
    const r = await p.finally(() => setBusy(false));
    if (r.ok) setInfo(r.info);
    else setError(r.error);
    return r.ok;
  };
  const days = info ? Math.floor((Date.now() - new Date(info.lastActivity).getTime()) / 86_400_000) : 0;
  const grants = sharing?.grants ?? [];

  return (
    <div className="mb-head">
      {info?.archivedAt && (
        <div className="banner admin" role="status">
          <Archive aria-hidden />
          <span>{t("bord.isGearchiveerd", { door: info.archivedByName ? ` door ${info.archivedByName}` : "" })}</span>
          {info.canManage && (
            <button type="button" className="btn" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => run(setBoardArchivedAction(boardId, false))}>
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
            <button type="button" className="btn" disabled={busy} onClick={() => run(setBoardArchivedAction(boardId, true))}>{t("bord.archiveren")}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => run(keepBoardAction(boardId))}>{t("bord.nogInGebruik")}</button>
          </span>
        </div>
      )}

      <div className="mb-head-line">
        <div className="mb-head-title">
          <TitleEditor pageId={boardId} initial={title} editable={editable} className="mb-title" autoSize />
          {info && (
            <Popover label={t("bordkop.info")} triggerClassName="icon-btn mb-head-chevron" width={320} onClose={() => setError(null)} trigger={<ChevronDown aria-hidden />}>
              {() => <InfoPanel boardId={boardId} info={info} busy={busy} pick={(ownerId) => void run(setBoardOwnerAction(boardId, ownerId))} />}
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
          <button type="button" className="btn ghost small" onClick={onActivity} title={t("activiteit.titel")}>
            <History aria-hidden /> <span className="lbl">{t("activiteit.titel")}</span>
          </button>
          {sharing && (
            <Popover
              label={t("bordkop.delen")}
              triggerClassName="mb-share-trigger"
              width={360}
              trigger={
                <>
                  {grants.length > 0 && (
                    <span className="mb-faces" aria-hidden>
                      {grants.slice(0, 3).map((g) => <span key={g.userId} className="mb-avatar small" title={g.name}>{initials(g.name)}</span>)}
                      {grants.length > 3 && <span className="mb-avatar small more">+{grants.length - 3}</span>}
                    </span>
                  )}
                  <span className="btn small mb-share-btn"><UserPlus aria-hidden /> <span className="lbl">{t("bordkop.delen")}</span></span>
                </>
              }
            >
              <SharePanel boardId={boardId} grants={grants} colleagues={sharing.colleagues} />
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
                archive={() => void run(setBoardArchivedAction(boardId, true)).then((ok) => ok && close())}
                setApi={(blocked) => void run(setBoardApiBlockedAction(boardId, blocked))}
                canTrash={Boolean(sharing)}
                checklistOpen={Boolean(checklist && !checklist.closed)}
                startChecklist={() => {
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
function InfoPanel({ boardId, info, busy, pick }: { boardId: string; info: BoardOwnerInfo; busy: boolean; pick: (id: string) => void }) {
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
          <select value={info.ownerId} disabled={!people || busy} onChange={(e) => pick(e.target.value)}>
            {(!people || !people.some((p) => p.id === info.ownerId)) && <option value={info.ownerId}>{info.ownerName}</option>}
            {people?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <p className="muted small">{t("bord.eigenaarUitleg", { dagen: STALE_DAYS })}</p>
    </div>
  );
}

/** Delen, zoals Uitnodigen in Monday. Werkt met dezelfde formulieren als onder een gewone pagina. */
function SharePanel({ boardId, grants, colleagues }: { boardId: string; grants: { userId: string; name: string; level: Level }[]; colleagues: { id: string; name: string }[] }) {
  const granted = new Set(grants.map((g) => g.userId));
  const rest = colleagues.filter((c) => !granted.has(c.id));
  return (
    <div className="pop-form mb-share">
      {grants.length === 0 && <p className="muted pop-note">{t("bordkop.nietGedeeld")}</p>}
      {grants.map((g) => (
        <form key={g.userId} action={unshare} className="mb-share-row">
          <input type="hidden" name="pageId" value={boardId} />
          <input type="hidden" name="userId" value={g.userId} />
          <span className="mb-avatar small" aria-hidden>{initials(g.name)}</span>
          <span className="mb-share-name">{g.name} <span className="muted">· {LEVEL_LABELS[g.level]}</span></span>
          <SubmitButton className="btn ghost small">{t("bordkop.stopDelen")}</SubmitButton>
        </form>
      ))}
      {rest.length > 0 && (
        <form action={share} className="mb-share-add">
          <input type="hidden" name="pageId" value={boardId} />
          <select name="userId" aria-label={t("bordkop.collega")} required>
            {rest.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select name="level" aria-label={t("bordkop.rechten")} defaultValue="edit">
            {(["read", "comment", "edit", "full"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
          </select>
          <SubmitButton className="btn primary small">{t("bordkop.delen")}</SubmitButton>
        </form>
      )}
    </div>
  );
}

/** ⋯ naast Delen: alles wat je zelden nodig hebt. */
function MoreMenu({
  boardId,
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
      {canTrash && <MovePanel pageId={boardId} />}
      {info?.canManage && !info.archivedAt && (
        <button type="button" className="menu-item" disabled={busy} onClick={archive} title={t("bord.archiverenUitleg")}>
          <Archive aria-hidden /> {t("bord.archiveren")}
        </button>
      )}
      {info?.canManage && !info.archivedAt && !checklistOpen && (
        <button type="button" className="menu-item" disabled={busy} onClick={startChecklist} title={t("overstap.startenUitleg")}>
          <ListChecks aria-hidden /> {t("overstap.starten")}
        </button>
      )}
      {info?.canManage && (
        <label className="menu-item mb-more-check" title={info.apiBlockedInherited && !info.apiBlocked ? t("api.afgeschermdRuimte") : t("api.afschermenUitleg")}>
          <input type="checkbox" checked={info.apiBlocked} disabled={busy} onChange={(e) => setApi(e.target.checked)} />
          <span>{t("api.afschermen")}</span>
        </label>
      )}
      {canTrash && (
        <form action={trash}>
          <input type="hidden" name="pageId" value={boardId} />
          <SubmitButton className="menu-item danger">
            <Trash2 aria-hidden /> {t("bordkop.prullenbak")}
          </SubmitButton>
        </form>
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
    setBusy(true);
    setError(null);
    const r = await duplicatePageAction(boardId, { rows, automations, permissions }).catch(() => ({ ok: false as const, error: t("dupliceren.mislukt") }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    close();
    showToast(r.inPrivateSpace ? t("dupliceren.klaarPrive", { titel: r.title }) : t("dupliceren.klaar", { titel: r.title }));
    router.push(`/p/${r.id}`);
  };
  return (
    <div className="board-owner-panel duplicate-panel">
      <p className="muted small">{t("dupliceren.uitleg")}</p>
      <label className="setting">
        <input type="checkbox" checked={rows} disabled={busy} onChange={(e) => setRows(e.target.checked)} />
        <span>
          <b>{t("dupliceren.items")}</b>
          <span className="muted small">{t("dupliceren.itemsUitleg")}</span>
        </span>
      </label>
      <label className="setting">
        <input type="checkbox" checked={automations} disabled={busy} onChange={(e) => setAutomations(e.target.checked)} />
        <span>
          <b>{t("dupliceren.automatiseringen")}</b>
          <span className="muted small">{t("dupliceren.automatiseringenUitleg")}</span>
        </span>
      </label>
      <label className="setting">
        <input type="checkbox" checked={permissions} disabled={busy || !canManage} onChange={(e) => setPermissions(e.target.checked)} />
        <span>
          <b>{t("dupliceren.rechten")}</b>
          <span className="muted small">{canManage ? t("dupliceren.rechtenUitleg") : t("dupliceren.rechtenNiet")}</span>
        </span>
      </label>
      <button type="button" className="btn primary" disabled={busy} onClick={() => void go()}>
        <Copy aria-hidden /> {busy ? t("dupliceren.bezig") : t("dupliceren.knop")}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
