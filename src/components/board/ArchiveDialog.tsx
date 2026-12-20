"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { boardArchiveAction } from "@/app/actions";
import { ArchiveList } from "@/components/ArchiveList";
import { WorkspaceLink } from "@/components/Preload";
import type { ArchiveOverview } from "@/lib/archive-list";
import { t } from "@/lib/teksten";

/** Het archief van één bord (1.60, als tabel in 1.64), in een venster: wat van dit bord gearchiveerd is, met Terugzetten. */
export function ArchiveDialog({ boardId, onClose, onChanged }: { boardId: string; title?: string; onClose: () => void; onChanged: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<ArchiveOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ref.current?.showModal();
    void boardArchiveAction(boardId).then((r) => {
      if (!r.ok) return setError(r.error);
      setData({ entries: r.entries, boards: r.boards, me: r.me });
    });
  }, [boardId]);
  return (
    <dialog ref={ref} className="mb-dialog archive-dialog" onClose={onClose} aria-labelledby="arch-title">
      <header>
        <h2 id="arch-title">{t("archief.bordTitel")}</h2>
        <WorkspaceLink href={`/archief`} className="btn small ghost archive-dialog-all" onClick={() => ref.current?.close()}>
          {t("archief.volledigArchief")}
        </WorkspaceLink>
        <button type="button" className="icon-btn" aria-label="Sluiten" onClick={() => ref.current?.close()}>
          <X aria-hidden />
        </button>
      </header>
      <div className="archive-dialog-body" onClick={(e) => (e.target as HTMLElement).closest(".archive-item-title, .menu a") && ref.current?.close()}>
        <p className="muted small archive-intro">{t("archief.uitleg")}</p>
        {error && <p className="error" role="alert">{error}</p>}
        {!data && !error && <p className="muted" role="status">{t("archief.laden")}</p>}
        {data && <ArchiveList single boardId={boardId} entries={data.entries} boards={data.boards} me={data.me} onChanged={onChanged} />}
      </div>
    </dialog>
  );
}
