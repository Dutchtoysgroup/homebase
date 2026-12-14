"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore } from "lucide-react";
import { restoreArchivedRowAction, setBoardArchivedAction } from "@/app/actions";
import { WorkspaceLink } from "@/components/Preload";
import { showToast } from "@/components/Toast";
import type { RowArchiveInfo } from "@/lib/archive";
import { t } from "@/lib/teksten";

const day = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });

/**
 * Bovenaan een gearchiveerd item (1.64): dat het in het archief staat, sinds wanneer en door wie, met Terugzetten. Een
 * subitem wijst naar zijn hoofditem; een item in een gearchiveerde groep of op een gearchiveerd bord naar het archief.
 */
export function ArchivedBanner({ rowId, boardId, info, canRestore }: { rowId: string; boardId: string; info: RowArchiveInfo; canRestore: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const date = info.archivedAt ? day.format(new Date(info.archivedAt)) : null;
  const text =
    info.reason === "board"
      ? t("archief.bordGearchiveerdBanner")
      : date && info.archivedBy
        ? t("archief.staatInArchiefDoor", { datum: date, naam: info.archivedBy })
        : date
          ? t("archief.staatInArchiefSinds", { datum: date })
          : t("archief.staatInArchief");
  const why = info.reason === "group" && info.group ? t("archief.viaGroep", { groep: info.group }) : info.reason === "parent" ? t("archief.viaHoofditem") : null;

  const restore = async () => {
    setBusy(true);
    const r = info.reason === "board" ? await setBoardArchivedAction(boardId, false) : await restoreArchivedRowAction(rowId, null);
    setBusy(false);
    if (!r.ok) return showToast(r.error, { error: true });
    router.refresh();
  };

  return (
    <div className="banner archive-banner" role="status">
      <Archive aria-hidden />
      <span>
        {text}
        {why && <> {why}</>}.
      </span>
      <span className="archive-banner-actions">
        {info.reason === "parent" && info.parentId ? (
          <WorkspaceLink href={`/p/${info.parentId}`} className="btn small">{t("archief.openen")}</WorkspaceLink>
        ) : (
          <WorkspaceLink href="/archief" className="btn small ghost">{t("archief.titel")}</WorkspaceLink>
        )}
        {canRestore && (info.reason === "item" || info.reason === "group" || info.reason === "board") && (
          <button type="button" className="btn small" disabled={busy} onClick={() => void restore()}>
            <ArchiveRestore aria-hidden /> {info.reason === "board" ? t("archief.bordTerugzetten") : t("archief.terugzetten")}
          </button>
        )}
      </span>
    </div>
  );
}
