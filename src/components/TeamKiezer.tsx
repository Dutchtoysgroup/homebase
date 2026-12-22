"use client";

import { useState, useTransition } from "react";
import { trekVerzoekInAction, vraagTeamAction } from "@/app/actions";
import type { MijnVerzoek } from "@/lib/team-verzoek";
import { t } from "@/lib/teksten";
import { showToast } from "./Toast";

export interface TeamKeuze {
  teams: { id: string; name: string; icon: string | null }[];
  verzoek: MijnVerzoek | null;
}

/** "Bij welk team hoor je?" (besluit 22): kiezen, vragen, en zolang er niemand besliste ook weer intrekken. */
export function TeamKiezer({ keuze, kop = true }: { keuze: TeamKeuze; kop?: boolean }) {
  const [verzoek, setVerzoek] = useState(keuze.verzoek);
  const [bezig, start] = useTransition();

  if (verzoek?.status === "open")
    return (
      <div className="team-kiezer">
        <p>{t("teamVerzoek.wacht", { team: verzoek.team })}</p>
        <button
          type="button"
          className="btn small"
          disabled={bezig}
          onClick={() =>
            start(async () => {
              const r = await trekVerzoekInAction().catch(() => null);
              if (!r?.ok) return showToast(r?.error ?? t("startpakket.mislukt"), { error: true });
              // Was het net behandeld, dan blijft staan hoe het afliep.
              setVerzoek({ ...verzoek, status: r.status ?? "ingetrokken" });
              if (r.status === "ingetrokken") showToast(t("teamVerzoek.ingetrokkenKlaar"), { success: true });
            })
          }
        >
          {t("teamVerzoek.intrekken")}
        </button>
      </div>
    );
  if (!keuze.teams.length) return <p className="team-kiezer">{t("teamVerzoek.geenTeams")}</p>;
  return (
    <form
      className="team-kiezer"
      onSubmit={(e) => {
        e.preventDefault();
        const teamId = String(new FormData(e.currentTarget).get("team") ?? "");
        if (!teamId) return;
        start(async () => {
          const r = await vraagTeamAction(teamId).catch(() => null);
          if (!r?.ok) return showToast(r?.error ?? t("startpakket.mislukt"), { error: true });
          setVerzoek(r.verzoek);
        });
      }}
    >
      {kop && <strong>{t("teamVerzoek.vraag")}</strong>}
      <p>{verzoek?.status === "afgewezen" ? t("teamVerzoek.wasAfgewezen", { team: verzoek.team }) : t("teamVerzoek.uitleg")}</p>
      <div className="row">
        <select name="team" aria-label={t("teamVerzoek.vraag")} required defaultValue="">
          <option value="" disabled>{t("teamVerzoek.kies")}</option>
          {keuze.teams.map((s) => <option key={s.id} value={s.id}>{s.icon ? `${s.icon} ` : ""}{s.name}</option>)}
        </select>
        <button type="submit" className="btn small primary" disabled={bezig}>{t("teamVerzoek.knop")}</button>
      </div>
    </form>
  );
}
