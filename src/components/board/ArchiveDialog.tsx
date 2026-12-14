"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { boardArchiveAction } from "@/app/actions";
import { ArchiveList } from "@/components/ArchiveList";
import type { ArchiveBoard } from "@/lib/archive-list";
import { t } from "@/lib/teksten";

/** Het archief van één bord (1.60), in een venster: wat van dit bord gearchiveerd is, met Terugzetten. */
export function ArchiveDialog({ boardId, title, onClose, onChanged }: { boardId: string; title: string; onClose: () => void; onChanged: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [board, setBoard] = useState<ArchiveBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ref.current?.showModal();
    void boardArchiveAction(boardId).then((r) => {
      if (!r.ok) return setError(r.error);
      setBoard({ id: boardId, title, space: "", canEdit: r.canEdit, boardArchived: false, groups: r.groups.filter((g) => g.items.length || !g.bin) });
    });
  }, [boardId, title]);
  return (
    <dialog ref={ref} className="mb-dialog archive-dialog" onClose={onClose} aria-labelledby="arch-title">
      <header>
        <h2 id="arch-title">{t("archief.bordTitel")}</h2>
        <button type="button" className="icon-btn" aria-label="Sluiten" onClick={() => ref.current?.close()}>
          <X aria-hidden />
        </button>
      </header>
      <div className="archive-dialog-body" onClick={(e) => (e.target as HTMLElement).closest(".archive-item-title") && ref.current?.close()}>
        <p className="muted small archive-intro">{t("archief.uitleg")}</p>
        {error && <p className="error" role="alert">{error}</p>}
        {!board && !error && <p className="muted" role="status">{t("archief.laden")}</p>}
        {board && <ArchiveList single boards={board.groups.length ? [board] : []} onChanged={onChanged} />}
      </div>
    </dialog>
  );
}
