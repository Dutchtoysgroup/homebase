"use client";

import { useEffect, useState } from "react";
import { giveOnboardingAction } from "@/app/actions";
import { t } from "@/lib/teksten";
import { showToast } from "./Toast";

/**
 * Beheer: de startchecklist ook geven aan wie hem nog niet heeft (bijvoorbeeld wie al stage liep). De eerste klik
 * vraagt "Zeker weten?" in de knop zelf, zoals ConfirmSubmit; er komt geen los venster van de browser meer (NC-13).
 */
export function GiveOnboarding() {
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const klok = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(klok);
  }, [armed]);
  return (
    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={async () => {
        if (!armed) return setArmed(true);
        setArmed(false);
        setBusy(true);
        const n = await giveOnboardingAction().catch(() => -1);
        setBusy(false);
        showToast(n < 0 ? "Dat is niet gelukt." : n === 0 ? "Iedereen heeft de checklist al." : `${n} ${n === 1 ? "persoon kreeg" : "mensen kregen"} de checklist.`, { error: n < 0 });
      }}
    >
      {armed ? t("startstappen.gevenZeker") : t("startstappen.geven")}
    </button>
  );
}
