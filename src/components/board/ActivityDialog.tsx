"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { ActivityList } from "@/components/ActivityList";
import { t } from "@/lib/teksten";

/** De geschiedenis van een heel bord (4.6), in een venster. Een itemnaam opent het item in het paneel. */
export function ActivityDialog({ boardId, onClose, onReverted }: { boardId: string; onClose: () => void; onReverted: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="mb-dialog activity-dialog" onClose={onClose} aria-labelledby="act-title">
      <header>
        <h2 id="act-title">{t("activiteit.bordTitel")}</h2>
        <button type="button" className="icon-btn" aria-label="Sluiten" onClick={() => ref.current?.close()}>
          <X aria-hidden />
        </button>
      </header>
      <div className="activity-dialog-body" onClick={(e) => (e.target as HTMLElement).closest(".activity-item") && ref.current?.close()}>
        <ActivityList databaseId={boardId} onReverted={onReverted} onOpen={() => ref.current?.close()} />
      </div>
    </dialog>
  );
}
