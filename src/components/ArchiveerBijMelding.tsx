"use client";

import { useState } from "react";
import { Archive } from "lucide-react";
import { markNotificationsRead, markNotificationsUnreadAction, setBoardArchivedAction } from "@/app/actions";
import type { NotificationItem } from "@/lib/notifications";
import { announceNotificationsRead } from "@/lib/notification-events";
import { t } from "@/lib/teksten";
import { showToast } from "./Toast";
import { offerUndo } from "./UndoLayer";

/** Vraagt deze melding nog om "Archiveren?" (een bord dat stil ligt)? Alleen zolang je hem niet afhandelde. */
export const vraagtArchiveren = (n: Pick<NotificationItem, "kind" | "pageId" | "read">) => n.kind === "staleBoard" && Boolean(n.pageId) && !n.read;

/**
 * Archiveren vanuit de melding "… is 90 dagen niet bijgewerkt" (IB-17), in de bel en de Inbox. Met dezelfde controle als
 * op het bord zelf (setBoardArchived), en met Ongedaan maken: het bord staat er dan weer, en de melding ook.
 */
export function ArchiveerBijMelding({ n, onKlaar }: { n: NotificationItem; onKlaar?: (gelezen: boolean) => void }) {
  const [bezig, setBezig] = useState(false);
  if (!vraagtArchiveren(n)) return null;
  const doe = async () => {
    if (bezig) return;
    setBezig(true);
    const r = await setBoardArchivedAction(n.pageId!, true).catch(() => null);
    if (!r?.ok) {
      setBezig(false);
      return showToast(r?.error ?? t("opslaan.nietOpgeslagen"), { error: true });
    }
    await markNotificationsRead([n.id]).catch(() => {});
    setBezig(false);
    onKlaar?.(true);
    announceNotificationsRead(1);
    offerUndo(t("melding.bordGearchiveerd", { titel: n.pageTitle ?? "" }), {
      label: t("melding.bordTeruggezet", { titel: n.pageTitle ?? "" }),
      run: async () => {
        const back = await setBoardArchivedAction(n.pageId!, false);
        if (!back.ok) throw new Error(back.error);
        await markNotificationsUnreadAction([n.id]);
        onKlaar?.(false);
        announceNotificationsRead(1);
        return { restored: 1, skipped: 0 };
      },
    });
  };
  return (
    <span className="verzoek-knoppen">
      <button type="button" className="btn small" disabled={bezig} onClick={() => void doe()}>
        <Archive aria-hidden /> {t("bord.archiveren")}
      </button>
    </span>
  );
}
