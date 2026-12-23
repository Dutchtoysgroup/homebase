"use client";

import { maakRegelItemAction, quickAddMyWork, undoQuickAddMyWork } from "@/app/actions";
import { showToast } from "@/components/Toast";
import { offerUndo } from "@/components/UndoLayer";
import type { RegelBord } from "@/lib/een-regel-model";
import { t } from "@/lib/teksten";

/** Zoveel geplakte regels in één keer. */
export const MAX_PLAK = 50;

const verversen = () => window.dispatchEvent(new Event("homebase:rows-changed"));

/**
 * Een geplakte lijst in Ctrl+K en Snel vastleggen: elke regel letterlijk een to-do op Mijn dag, of een item op een bord.
 * Samen één stap om terug te draaien. Ging het halverwege mis, dan staat er bij hoeveel er zijn, met de rest als knop.
 */
export async function maakGeplakt(regels: string[], vandaag: string, bord?: RegelBord | null): Promise<number> {
  const ids: string[] = [];
  let fout = "";
  for (const titel of regels) {
    const r = bord
      ? await maakRegelItemAction({ boardId: bord.id, title: titel.slice(0, 300), deadline: null, people: [], groupId: bord.groepId ?? null }).catch(() => null)
      : await quickAddMyWork({ titel, deadline: null, prioriteit: null, herhaling: null }, undefined, false, { myDay: vandaag }).catch(() => null);
    if (!r?.ok) {
      fout = r && "error" in r && r.error ? r.error : t("invoer.nietOpgeslagen");
      break;
    }
    ids.push(r.id);
  }
  verversen();
  const rest = regels.slice(ids.length);
  if (!ids.length) {
    showToast(fout, { error: true, actions: [{ label: t("invoer.opnieuw"), run: () => void maakGeplakt(regels, vandaag, bord) }] });
    return 0;
  }
  const n = ids.length;
  const tekst = rest.length ? t("eenRegel.plakDeelsAlles", { n, totaal: regels.length }) : bord ? t("palet.plakItemsGemaakt", { n, bord: bord.title }) : t("eenRegel.plakGemaakt", { n });
  offerUndo(tekst, {
    label: bord ? t("palet.plakItemsTerug", { n }) : t("eenRegel.plakTerug", { n }),
    run: async () => {
      const weg = await Promise.all(ids.map((id) => undoQuickAddMyWork(id, bord ? undefined : vandaag).catch(() => ({ ok: false as const }))));
      verversen();
      const terug = weg.filter((x) => x.ok).length;
      return { restored: terug, skipped: n - terug };
    },
  }, rest.length ? { actions: [{ label: t("eenRegel.plakRest"), run: () => void maakGeplakt(rest, vandaag, bord) }] } : {});
  return n;
}
