"use client";

import { onTempSettled, runOptimistic, type OptimisticAction, type Outcome } from "@/lib/optimistisch";
import { t } from "@/lib/teksten";
import { showToast } from "./Toast";

/**
 * Optimistisch opslaan met de melding erbij (F6): mislukt het, dan "Niet opgeslagen · Opnieuw" (met de reden van de
 * server als die er is). Het patroon zelf staat in `src/lib/optimistisch.ts`.
 */
export function opslaan<T>(action: OptimisticAction<T>): Promise<Outcome<T>> {
  return runOptimistic(action, (error, retry) =>
    showToast(error ? t("opslaan.nietOpgeslagenOmdat", { reden: error }) : t("opslaan.nietOpgeslagen"), {
      error: true,
      actions: [{ label: t("opslaan.opnieuw"), run: retry }],
    }),
  );
}

// Een paneel dat al openging voor iets nieuws (`?item=<tijdelijk id>`): na het antwoord naar het echte id, of dicht
// als het maken mislukte.
if (typeof window !== "undefined") {
  onTempSettled((temp, real) => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("item") !== temp) return;
    if (real) url.searchParams.set("item", real);
    else {
      url.searchParams.delete("item");
      url.searchParams.delete("tab");
    }
    // Zonder eigen state, zoals closeItem: dan neemt de router van Next de nieuwe URL over.
    window.history.replaceState(null, "", url);
  });
}
