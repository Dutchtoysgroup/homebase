"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { behandelVerzoekAction } from "@/app/actions";
import type { NotificationItem } from "@/lib/notifications";
import { announceNotificationsRead } from "@/lib/notification-events";
import type { Behandeld } from "@/lib/team-verzoek";
import { t } from "@/lib/teksten";
import { showToast } from "./Toast";

/**
 * Goedkeuren en Afwijzen bij een verzoek voor een team: in het belletje, de Inbox en op de teampagina. Is het intussen
 * behandeld of ingetrokken, dan staat dat er in plaats van de knoppen. Afgewezen kan terug met "Toch goedkeuren".
 */
export function TeamVerzoekKnoppen({ verzoekId, status = "open", tab, onKlaar }: { verzoekId: string; status?: string; tab?: number; onKlaar?: () => void }) {
  const [bezig, setBezig] = useState(false);
  const [uit, setUit] = useState<Behandeld | null>(null);
  const nu = uit?.status ?? status;

  const beslis = async (akkoord: boolean, toch = false) => {
    if (bezig) return;
    setBezig(true);
    const r = await behandelVerzoekAction(verzoekId, akkoord, toch).catch(() => null);
    setBezig(false);
    if (!r?.ok) return showToast(r?.error ?? t("startpakket.mislukt"), { error: true });
    setUit(r);
    onKlaar?.();
    announceNotificationsRead(1);
    showToast(r.tekst, r.al ? {} : { success: true });
  };

  return (
    <span className="verzoek-knoppen" aria-live="polite">
      {nu === "open" && (
        <>
          <button type="button" className="btn small primary" tabIndex={tab} disabled={bezig} onClick={() => void beslis(true)}><Check aria-hidden /> {t("teamVerzoek.goedkeuren")}</button>
          <button type="button" className="btn small" tabIndex={tab} disabled={bezig} onClick={() => void beslis(false)}><X aria-hidden /> {t("teamVerzoek.afwijzen")}</button>
        </>
      )}
      {uit && <span className="muted">{uit.tekst}</span>}
      {nu === "afgewezen" && <button type="button" className="btn small ghost" tabIndex={tab} disabled={bezig} onClick={() => void beslis(true, true)}>{t("teamVerzoek.toch")}</button>}
    </span>
  );
}

/** De knoppen bij een melding, of niets als het geen verzoek is waar jij over beslist. */
export function VerzoekBijMelding({ n, tab, onKlaar }: { n: Pick<NotificationItem, "kind" | "details">; tab?: number; onKlaar?: () => void }) {
  if (n.kind !== "teamRequest" || n.details?.antwoord || typeof n.details?.verzoek !== "string") return null;
  const status = String(n.details.status ?? "open");
  if (status !== "open" && status !== "afgewezen") return null;
  return <TeamVerzoekKnoppen verzoekId={n.details.verzoek} status={status} tab={tab} onKlaar={onKlaar} />;
}
