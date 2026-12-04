"use client";

import { useSyncExternalStore } from "react";
import { CircleCheck, RotateCw, WifiOff, TriangleAlert } from "lucide-react";
import { discardFailed, queueServerSnapshot, queueSnapshot, retryNow, subscribeQueue } from "@/lib/sync-queue";
import { t } from "@/lib/teksten";

/**
 * De verbindingsbalk (R49): "Geen verbinding – wijzigingen worden bewaard", een wijziging die de server weigerde met
 * "Opnieuw proberen", en kort "Weer verbonden" als alles is aangekomen. Zie src/lib/sync-queue.ts.
 */
export function ConnectionBar() {
  const s = useSyncExternalStore(subscribeQueue, queueSnapshot, queueServerSnapshot);
  if (s.failed.length) {
    return (
      <div className="conn-bar is-error" role="alert">
        <TriangleAlert aria-hidden size={16} />
        <span>{s.failed.length === 1 ? t("verbinding.mislukt", { wat: s.failed[0].label }) : t("verbinding.misluktMeer", { n: s.failed.length })}</span>
        {s.failed.length === 1 && s.failed[0].error && <span className="conn-detail">{s.failed[0].error}</span>}
        <button type="button" className="btn small" onClick={retryNow}>
          <RotateCw aria-hidden size={14} /> {t("verbinding.opnieuw")}
        </button>
        <button type="button" className="btn ghost small" onClick={discardFailed}>{t("verbinding.weggooien")}</button>
      </div>
    );
  }
  if (!s.online) {
    return (
      <div className="conn-bar is-offline" role="status" aria-live="polite">
        <WifiOff aria-hidden size={16} />
        <span>{s.pending ? t("verbinding.wachtend", { n: s.pending }) : t("verbinding.weg")}</span>
        {s.pending > 0 && (
          <button type="button" className="btn ghost small" onClick={retryNow}>
            <RotateCw aria-hidden size={14} /> {t("verbinding.opnieuw")}
          </button>
        )}
      </div>
    );
  }
  if (s.pending) {
    return (
      <div className="conn-bar is-busy" role="status" aria-live="polite">
        <RotateCw aria-hidden size={16} className="spin" />
        <span>{t("verbinding.bezig", { n: s.pending })}</span>
      </div>
    );
  }
  if (s.recovered) {
    return (
      <div className="conn-bar is-ok" role="status" aria-live="polite">
        <CircleCheck aria-hidden size={16} />
        <span>{t("verbinding.terug")}</span>
      </div>
    );
  }
  return null;
}
