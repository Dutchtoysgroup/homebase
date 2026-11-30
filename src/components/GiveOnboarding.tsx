"use client";

import { useState } from "react";
import { giveOnboardingAction } from "@/app/actions";
import { showToast } from "./Toast";

/** Beheer: de startchecklist ook geven aan wie hem nog niet heeft (bijvoorbeeld wie al stage liep). */
export function GiveOnboarding() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={async () => {
        if (!confirm("De startchecklist geven aan iedereen die hem nog niet heeft? Hij komt in hun privé-ruimte.")) return;
        setBusy(true);
        const n = await giveOnboardingAction().catch(() => -1);
        setBusy(false);
        showToast(n < 0 ? "Dat is niet gelukt." : n === 0 ? "Iedereen heeft de checklist al." : `${n} ${n === 1 ? "persoon kreeg" : "mensen kregen"} de checklist.`, { error: n < 0 });
      }}
    >
      Geven aan wie hem nog niet heeft
    </button>
  );
}
