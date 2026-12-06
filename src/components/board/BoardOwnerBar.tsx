"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, BellRing, ChevronDown, Copy, Crown, ShieldOff } from "lucide-react";
import { duplicatePageAction, boardOwnerCandidatesAction, keepBoardAction, setBoardApiBlockedAction, setBoardArchivedAction, setBoardFollowAction, setBoardOwnerAction } from "@/app/actions";
import type { BoardFollowLevel } from "@/lib/follows";
import type { BoardOwnerInfo } from "@/lib/board-owner";
import { STALE_DAYS } from "@/lib/board-owner-model";
import { Popover } from "@/components/database/Popover";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";

/**
 * Boven een bord (R40): wie de eigenaar is (en die wijzigen), archiveren, en de vraag "Archiveren?" als het bord
 * 90 dagen stil ligt. Een gearchiveerd bord krijgt een balk met Terugzetten.
 */
export function BoardOwnerBar({ boardId, initial, follow: initialFollow }: { boardId: string; initial: BoardOwnerInfo; follow: BoardFollowLevel }) {
  const [info, setInfo] = useState(initial);
  const [follow, setFollow] = useState(initialFollow);
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const days = Math.floor((Date.now() - new Date(info.lastActivity).getTime()) / 86_400_000);

  const run = async (p: Promise<{ ok: true; info: BoardOwnerInfo } | { ok: false; error: string }>) => {
    setBusy(true);
    setError(null);
    const r = await p.finally(() => setBusy(false));
    if (r.ok) setInfo(r.info);
    else setError(r.error);
  };

  return (
    <div className="board-owner">
      {info.archivedAt && (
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
      {info.stale && info.canManage && (
        <div className="banner info" role="status">
          <Archive aria-hidden />
          <span>{t("bord.stil", { dagen: days })}</span>
          <span className="board-owner-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => run(setBoardArchivedAction(boardId, true))}>{t("bord.archiveren")}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => run(keepBoardAction(boardId))}>{t("bord.nogInGebruik")}</button>
          </span>
        </div>
      )}
      <div className="board-owner-line">
        <Crown aria-hidden />
        {info.canManage ? (
          <Popover
            label={t("bord.eigenaarWijzigen")}
            triggerClassName="board-owner-trigger"
            width={300}
            onClose={() => setError(null)}
            trigger={
              <>
                {t("bord.eigenaar")}: <b>{info.isOwner ? "jij" : info.ownerName}</b> <ChevronDown aria-hidden />
              </>
            }
          >
            {(close) => (
              <OwnerPanel
                info={info}
                people={people}
                busy={busy}
                load={() => {
                  if (!people) void boardOwnerCandidatesAction(boardId).then((r) => (r.ok ? setPeople(r.people) : setError(r.error)));
                }}
                pick={(ownerId) => void run(setBoardOwnerAction(boardId, ownerId)).then(close)}
                archive={() => void run(setBoardArchivedAction(boardId, true)).then(close)}
                setApi={(blocked) => void run(setBoardApiBlockedAction(boardId, blocked))}
              />
            )}
          </Popover>
        ) : (
          <span>
            {t("bord.eigenaar")}: <b>{info.ownerName}</b>
          </span>
        )}
        {(info.apiBlocked || info.apiBlockedInherited) && (
          <>
            <span className="board-owner-sep" aria-hidden>·</span>
            <span className="board-api-off" title={info.apiBlocked ? t("api.afschermenUitleg") : t("api.afgeschermdRuimte")}>
              <ShieldOff aria-hidden /> {t("api.afgeschermdBord")}
            </span>
          </>
        )}
        <span className="board-owner-sep" aria-hidden>·</span>
        <Popover label={t("dupliceren.titel")} triggerClassName="board-owner-trigger" width={320} trigger={<><Copy aria-hidden /> {t("dupliceren.knop")}</>}>
          {(close) => <DuplicatePanel boardId={boardId} canManage={info.canManage} close={close} />}
        </Popover>
        <span className="board-owner-sep" aria-hidden>·</span>
        <BellRing aria-hidden />
        <label className="board-follow">
          <span className="sr-only">{t("bord.volgen")}</span>
          <select
            value={follow}
            title={t(`bord.volgen.${follow}.uitleg`)}
            onChange={(e) => {
              const next = e.target.value as BoardFollowLevel;
              const prev = follow;
              setFollow(next);
              void setBoardFollowAction(boardId, next).then((r) => {
                if (!r.ok) {
                  setFollow(prev);
                  setError(r.error);
                }
              });
            }}
          >
            {(["all", "mentions", "none"] as const).map((l) => (
              <option key={l} value={l}>{t(`bord.volgen.${l}`)}</option>
            ))}
          </select>
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

function OwnerPanel({ info, people, busy, load, pick, archive, setApi }: { info: BoardOwnerInfo; people: { id: string; name: string }[] | null; busy: boolean; load: () => void; pick: (id: string) => void; archive: () => void; setApi: (blocked: boolean) => void }) {
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="board-owner-panel">
      <label>
        <span>{t("bord.eigenaarWijzigen")}</span>
        <select value={info.ownerId} disabled={!people || busy} onChange={(e) => pick(e.target.value)}>
          {!people && <option value={info.ownerId}>{info.ownerName}</option>}
          {people && !people.some((p) => p.id === info.ownerId) && <option value={info.ownerId}>{info.ownerName}</option>}
          {people?.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>
      <p className="muted small">{t("bord.eigenaarUitleg", { dagen: STALE_DAYS })}</p>
      {!info.archivedAt && (
        <>
          <button type="button" className="btn" disabled={busy} onClick={archive}>
            <Archive aria-hidden /> {t("bord.archiveren")}
          </button>
          <p className="muted small">{t("bord.archiverenUitleg")}</p>
        </>
      )}
      <label className="setting board-api-setting">
        <input type="checkbox" checked={info.apiBlocked} disabled={busy} onChange={(e) => setApi(e.target.checked)} />
        <span>
          <b>{t("api.afschermen")}</b>
          <span className="muted small">{info.apiBlockedInherited && !info.apiBlocked ? t("api.afgeschermdRuimte") : t("api.afschermenUitleg")}</span>
        </span>
      </label>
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
