"use client";

import { createContext, useContext, useMemo } from "react";
import { FlaskConical } from "lucide-react";
import type { LabFlag } from "@/lib/labs-model";
import { t } from "@/lib/teksten";

/**
 * Homebase Labs in de browser. De werkplek-layout leest één keer per verzoek welke functies voor jou aan staan en
 * geeft ze hier door; clientcode vraagt `useLab("inbox-naar-nul")`. Bij "Bekijk als" zijn het de flags van de
 * testgebruiker.
 */
const LabsContext = createContext<ReadonlySet<LabFlag>>(new Set());

export function LabsProvider({ flags, children }: { flags: LabFlag[]; children: React.ReactNode }) {
  const set = useMemo(() => new Set(flags), [flags]);
  return <LabsContext.Provider value={set}>{children}</LabsContext.Provider>;
}

/** Staat deze Labs-functie aan voor wie er nu kijkt? */
export function useLab(flag: LabFlag): boolean {
  return useContext(LabsContext).has(flag);
}

/** Alle Labs-functies die aan staan. */
export function useLabs(): ReadonlySet<LabFlag> {
  return useContext(LabsContext);
}

/** Klein label "Labs" naast de kop van een Labs-functie (besluit 37), zodat collega's snappen waarom schermen verschillen. */
export function LabsLabel() {
  return (
    <span className="tag" title={t("labs.labelUitleg")}>
      <FlaskConical aria-hidden /> {t("labs.label")}
    </span>
  );
}
