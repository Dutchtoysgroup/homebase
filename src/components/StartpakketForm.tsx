"use client";

import { useState, useTransition } from "react";
import { saveStartpakketAction } from "@/app/actions";
import { t } from "@/lib/teksten";
import { tekstVanPakket } from "@/lib/startpakket-model";
import type { StartpakketInfo } from "@/lib/startpakket";

/** Het startpakket van een team aanpassen: gewone regels tekst, zoals de startchecklist in Beheer. */
export function StartpakketForm({ info }: { info: StartpakketInfo }) {
  const [uit, setUit] = useState<{ message?: string; error?: string } | null>(null);
  const [bezig, start] = useTransition();
  const p = tekstVanPakket(info.pakket);
  const rijen = (s: string, min: number) => Math.min(14, Math.max(min, s.split("\n").length + 1));
  // Een teamlead kijkt mee tot een beheerder de eerste versie heeft opgeslagen: dan geen lege, grijze velden.
  if (!info.magAanpassen)
    return (
      <p>
        {t("startpakket.eerstBeheer")}
        {info.pakket.lijsten.length > 0 && <> {t("startpakket.nuLijsten", { lijsten: info.pakket.lijsten.map((l) => l.naam).join(", ") })}</>}
      </p>
    );
  return (
    <form
      className="onboarding-form"
      // Geen `action`: die zet de velden na afloop terug, en dan ben je bij een fout kwijt wat je typte.
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        start(async () => setUit(await saveStartpakketAction(null, form).catch(() => ({ error: t("startpakket.mislukt") }))));
      }}
    >
      <input type="hidden" name="teamId" value={info.teamId} />
      {!info.eigen && <p className="muted">{t("startpakket.standaard")}</p>}
      <label className="row-check">
        <input type="checkbox" name="aan" defaultChecked={p.aan} /> {t("startpakket.aan")}
      </label>
      <label>
        {t("startpakket.lijsten")}
        <textarea name="lijsten" rows={rijen(p.lijsten, 3)} defaultValue={p.lijsten} />
        <span className="muted">{t("startpakket.lijstenHulp")}</span>
      </label>
      <label>
        {t("startpakket.stappen")}
        <textarea name="stappen" rows={rijen(p.stappen, 3)} defaultValue={p.stappen} />
        <span className="muted">{t("startpakket.stappenHulp")}</span>
      </label>
      <label>
        {t("startpakket.welkomTitel")}
        <input name="welkomTitel" defaultValue={p.welkomTitel} maxLength={120} />
      </label>
      <label>
        {t("startpakket.welkomTekst")}
        <textarea name="welkomTekst" rows={rijen(p.welkomTekst, 3)} defaultValue={p.welkomTekst} maxLength={10000} />
        <span className="muted">{t("startpakket.welkomHulp")}</span>
      </label>
      <div className="row">
        <button type="submit" className="btn primary" disabled={bezig}>{t("startpakket.opslaan")}</button>
      </div>
      {uit?.error && <div className="banner error" role="alert">{uit.error}</div>}
      {uit?.message && <div className="banner admin" role="status">{uit.message}</div>}
    </form>
  );
}
