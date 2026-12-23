"use client";

import { onTempSettled, runOptimistic, type OptimisticAction, type Outcome } from "@/lib/optimistisch";
import { t } from "@/lib/teksten";
import { showToast } from "./Toast";

/**
 * Optimistisch opslaan met de melding erbij (F6): mislukt het, dan "Niet opgeslagen · Opnieuw" (met de reden van de
 * server als die er is). Het patroon zelf staat in `src/lib/optimistisch.ts`.
 */
export function opslaan<T>(action: OptimisticAction<T>): Promise<Outcome<T>> {
  return runOptimistic(action, meldNietOpgeslagen);
}

/** Zo lang staat de melding er; wat in die tijd ook mislukt, komt in dezelfde melding. */
const SAMEN_MS = 8000;
let opnieuw: (() => void)[] = [];
let laatst = 0;

/**
 * "Niet opgeslagen · Opnieuw". Er is maar één melding tegelijk: mislukken er meer kort na elkaar (een bulkactie van
 * twaalf items), dan staat het aantal erin en probeert Opnieuw ze allemaal, niet alleen de laatste.
 */
export function meldNietOpgeslagen(error: string | null, retry: () => void) {
  const nu = Date.now();
  opnieuw = nu - laatst < SAMEN_MS ? [...opnieuw, retry] : [retry];
  laatst = nu;
  const alle = opnieuw;
  const tekst = alle.length > 1 ? t("opslaan.aantal", { n: alle.length }) : t("opslaan.nietOpgeslagen");
  showToast(error ? (alle.length > 1 ? `${tekst}: ${error}` : t("opslaan.nietOpgeslagenOmdat", { reden: error })) : tekst, {
    error: true,
    actions: [
      {
        label: t("opslaan.opnieuw"),
        run: () => {
          opnieuw = [];
          laatst = 0;
          for (const doe of alle) doe();
        },
      },
    ],
  });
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
