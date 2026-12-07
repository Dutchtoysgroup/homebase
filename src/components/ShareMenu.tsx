"use client";

import { useEffect, useState } from "react";
import { Share2 } from "lucide-react";
import { pageSharingAction, sharePageAction, unsharePageAction } from "@/app/actions";
import type { PageSharing } from "@/lib/access";
import { LEVEL_LABELS } from "@/lib/permissions";
import { Popover } from "@/components/database/Popover";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";

const GRANT_LEVELS = ["read", "comment", "edit", "full"] as const;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

/**
 * Knop Delen voor een pagina buiten de pagina zelf, zoals een notitie op Notities & taken. Haalt bij openen de stand
 * op en werkt met dezelfde rechten als het deelpaneel onder een pagina (alleen wie mag delen, ziet de inhoud).
 */
export function ShareMenu({
  pageId,
  initialCount = 0,
  onChange,
  className = "btn ghost small tt-reminder-btn",
}: {
  pageId: string;
  /** Met hoeveel collega's al gedeeld (zolang het menu nog niet open is geweest). */
  initialCount?: number;
  /** Na delen of stoppen, bijvoorbeeld om de lijst Gedeeld bij te werken. */
  onChange?: () => void;
  className?: string;
}) {
  const [count, setCount] = useState<number>(initialCount);
  useEffect(() => setCount(initialCount), [initialCount]);
  return (
    <Popover
      label={count ? t("delen.aantal", { aantal: count }) : t("delen.titel")}
      triggerClassName={className + (count ? " set" : "")}
      width={340}
      trigger={
        <>
          <Share2 aria-hidden /> <span className="tt-reminder-label">{count ? count : t("delen.knop")}</span>
        </>
      }
    >
      <SharePanel key={pageId} pageId={pageId} onCount={setCount} onChange={onChange} />
    </Popover>
  );
}

function SharePanel({ pageId, onCount, onChange }: { pageId: string; onCount: (n: number) => void; onChange?: () => void }) {
  const [sharing, setSharing] = useState<PageSharing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [userId, setUserId] = useState("");
  const [level, setLevel] = useState<(typeof GRANT_LEVELS)[number]>("edit");

  const apply = (r: Awaited<ReturnType<typeof pageSharingAction>>) => {
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    setSharing(r.sharing);
    onCount(r.sharing.grants.length);
    setUserId((u) => (r.sharing.colleagues.some((c) => c.id === u) ? u : r.sharing.colleagues[0]?.id ?? ""));
    return true;
  };

  useEffect(() => {
    let live = true;
    void pageSharingAction(pageId).then((r) => live && apply(r));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);

  const add = async () => {
    if (!userId || busy) return;
    const name = sharing?.colleagues.find((c) => c.id === userId)?.name ?? "";
    setBusy(true);
    const ok = apply(await sharePageAction(pageId, userId, level));
    setBusy(false);
    if (ok) {
      showToast(t("delen.gedeeld", { naam: name }), { success: true });
      onChange?.();
    }
  };

  const remove = async (id: string, name: string) => {
    setBusy(true);
    const ok = apply(await unsharePageAction(pageId, id));
    setBusy(false);
    if (ok) {
      showToast(t("delen.gestopt", { naam: name }));
      onChange?.();
    }
  };

  if (error) return <p className="pop-note share-error">{error}</p>;
  if (!sharing) return <p className="muted pop-note">{t("delen.laden")}</p>;
  return (
    <div className="pop-form mb-share">
      <p className="muted pop-note">{t("delen.uitleg")}</p>
      {sharing.grants.length === 0 && <p className="muted pop-note">{t("delen.niemand")}</p>}
      {sharing.grants.map((g) => (
        <div key={g.userId} className="mb-share-row">
          <span className="mb-avatar small" aria-hidden>{initials(g.name)}</span>
          <span className="mb-share-name">{g.name} <span className="muted">· {LEVEL_LABELS[g.level]}</span></span>
          <button type="button" className="btn ghost small" disabled={busy} onClick={() => void remove(g.userId, g.name)}>{t("delen.stop")}</button>
        </div>
      ))}
      {sharing.colleagues.length > 0 ? (
        <div className="mb-share-add">
          <select aria-label={t("delen.collega")} value={userId} onChange={(e) => setUserId(e.target.value)}>
            {sharing.colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select aria-label={t("delen.rechten")} value={level} onChange={(e) => setLevel(e.target.value as (typeof GRANT_LEVELS)[number])}>
            {GRANT_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
          </select>
          <button type="button" className="btn primary small" disabled={busy || !userId} onClick={() => void add()}>{t("delen.knop")}</button>
        </div>
      ) : (
        <p className="muted pop-note">{t("delen.alleCollegas")}</p>
      )}
    </div>
  );
}
