"use client";

import { herstelAction } from "@/app/actions";
import { herstelStep, type ActionResult } from "@/lib/undo-steps";
import { opslaan } from "./opslaan";
import { showToast } from "./Toast";
import { offerUndo } from "./UndoLayer";

/**
 * Iets zonder prullenbak weghalen: het verdwijnt meteen, met "… verwijderd · Ongedaan maken" (en Ctrl+Z). Mislukt het,
 * dan staat het er weer met "Niet opgeslagen · Opnieuw". Terugzetten gaat met de herstelbon van de server
 * (src/lib/herstel.ts); daarna haalt `after` het scherm bij.
 */
export async function haalWeg<T extends object>(o: {
  /** Uit beeld, en weer terug als het niet lukte. */
  apply: () => void;
  revert: () => void;
  haal: () => Promise<({ ok: true; bon: string | null } & T) | Extract<ActionResult, { ok: false }>>;
  /** Wat er in de melding staat na weghalen, en na terugzetten. */
  weg: string;
  terug: string;
  scope: string;
  after?: () => unknown;
}): Promise<boolean> {
  const out = await opslaan({
    apply: o.apply,
    send: o.haal,
    failure: (r) => !r.ok && r.error,
    revert: o.revert,
    commit: (r) => {
      if (!r.ok) return;
      const step = herstelStep(r.bon, o.terug, o.scope, { herstel: herstelAction, after: o.after });
      if (step) offerUndo(o.weg, step);
      else showToast(o.weg);
    },
  });
  return out.ok;
}
