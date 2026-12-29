"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, LayoutTemplate } from "lucide-react";
import { bewaarAlsTeamSjabloonAction, bewaarVoorstelAction, haalTeamSjabloonWegAction, wijzigTeamSjabloonAction } from "@/app/actions";
import { MAX_KORT, MAX_NAAM, type TeamSjabloonKenmerk } from "@/lib/team-sjabloon-model";
import type { BewaarVoorstel } from "@/lib/team-sjablonen";
import { t } from "@/lib/teksten";
import { must } from "@/lib/undo-steps";
import { Popover } from "./database/Popover";
import { showToast } from "./Toast";
import { offerUndo } from "./UndoLayer";

const mislukt = () => ({ ok: false as const, error: t("opslaan.nietOpgeslagen") });
type Router = ReturnType<typeof useRouter>;

/** Weghalen en terugzetten, zodat beide kanten met Ongedaan maken werken. */
const wegStap = (id: string, naam: string, weg: boolean, na?: () => void) => ({
  label: t(weg ? "teamsjabloon.weg" : "teamsjabloon.terug", { naam }),
  scope: "paginas",
  run: async () => {
    await must(haalTeamSjabloonWegAction(id, !weg));
    na?.();
    return { restored: 1, skipped: 0 };
  },
});

/** In het menu ⋯ van een pagina: een kopie als sjabloon voor een team bewaren. */
export function SjabloonBewaren({ pageId, terug, klaar }: { pageId: string; terug: () => void; klaar: () => void }) {
  const router = useRouter();
  const [voorstel, setVoorstel] = useState<BewaarVoorstel | null>(null);
  const [fout, setFout] = useState<string | null>(null);
  const [bezig, setBezig] = useState(false);
  const [naam, setNaam] = useState("");
  const [kort, setKort] = useState("");
  const [team, setTeam] = useState("");
  const [datum, setDatum] = useState(false);
  useEffect(() => {
    let live = true;
    void bewaarVoorstelAction(pageId).catch(mislukt).then((r) => {
      if (!live) return;
      if (!r.ok) return setFout(r.error);
      setVoorstel(r.voorstel);
      setNaam(r.voorstel.naam);
      setDatum(r.voorstel.datum);
      setTeam(r.voorstel.team ?? "");
    });
    return () => { live = false; };
  }, [pageId]);

  const gekozen = voorstel?.teams.find((x) => x.id === team);
  const bewaar = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (bezig) return;
    setBezig(true);
    setFout(null);
    const r = await bewaarAlsTeamSjabloonAction(pageId, { spaceId: team, naam, kort, datum }).catch(mislukt);
    setBezig(false);
    if (!r.ok) return setFout(r.error);
    offerUndo(t("teamsjabloon.bewaard", { naam: r.naam, team: r.team }), wegStap(r.id, r.naam, true), {
      actions: [{ label: t("teamsjabloon.bekijken"), run: () => router.push(`/p/${r.id}`) }],
    });
    klaar();
  };

  return (
    <div
      role="dialog"
      aria-label={t("teamsjabloon.bewaren")}
      onKeyDown={(e) => {
        // Letters zijn hier tekst, geen sneltoets.
        e.stopPropagation();
        if (e.key !== "Escape") return;
        e.preventDefault();
        terug();
      }}
    >
      <button type="button" className="menu-back" onClick={terug}><ArrowLeft aria-hidden /> {t("teamsjabloon.bewaren")}</button>
      {!voorstel && <p className={fout ? "pop-note share-error sjab-bewaar" : "muted page-menu-note"} role={fout ? "alert" : undefined}>{fout ?? t("teamsjabloon.laden")}</p>}
      {voorstel && !voorstel.teams.length && <p className="muted page-menu-note">{t("teamsjabloon.geenTeams")}</p>}
      {voorstel && voorstel.teams.length > 0 && (
        <form className="pop-form sjab-bewaar" onSubmit={bewaar}>
          <p className="pop-note muted">{t("teamsjabloon.uitleg")}</p>
          <label>
            {t("teamsjabloon.naam")}
            <input className="pop-input" autoFocus required maxLength={MAX_NAAM} value={naam} autoComplete="off" data-1p-ignore onFocus={(e) => e.target.select()} onChange={(e) => { setNaam(e.target.value); setFout(null); }} />
          </label>
          <UitlegVelden kort={kort} setKort={setKort} datum={datum} setDatum={setDatum} />
          <label>
            {t("teamsjabloon.team")}
            <select required value={team} onChange={(e) => { setTeam(e.target.value); setFout(null); }}>
              {!voorstel.team && <option value="">{t("teamsjabloon.kies")}</option>}
              {voorstel.teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <p className="pop-note muted" aria-live="polite">
            {gekozen && <>{t("teamsjabloon.wieZiet", { team: gekozen.name })} </>}
            {t("teamsjabloon.vinkjes")}
            {gekozen && gekozen.borden > 0 && <> {t("teamsjabloon.bordenBlijven", { n: gekozen.borden })}</>}
          </p>
          {fout && <p className="pop-note share-error" role="alert">{fout}</p>}
          <button type="submit" className={"btn primary" + (bezig ? " is-pending" : "")} aria-busy={bezig || undefined}>{t("teamsjabloon.bewaar")}</button>
        </form>
      )}
    </div>
  );
}

function UitlegVelden({ kort, setKort, datum, setDatum, eerst }: { kort: string; setKort: (v: string) => void; datum: boolean; setDatum: (v: boolean) => void; eerst?: boolean }) {
  return (
    <>
      <label>
        {t("teamsjabloon.kort")}
        <input className="pop-input" autoFocus={eerst} maxLength={MAX_KORT} value={kort} placeholder={t("teamsjabloon.kortVoorbeeld")} autoComplete="off" data-1p-ignore onChange={(e) => setKort(e.target.value)} />
      </label>
      <label className="row-check">
        <input type="checkbox" checked={datum} onChange={(e) => setDatum(e.target.checked)} /> {t("teamsjabloon.datum")}
      </label>
    </>
  );
}

async function haalWeg(router: Router, id: string, naam: string) {
  const r = await haalTeamSjabloonWegAction(id).catch(mislukt);
  if (!r.ok) return showToast(r.error, { error: true });
  offerUndo(t("teamsjabloon.weg", { naam }), wegStap(id, naam, false, () => router.push(`/p/${id}`)));
  router.push("/");
}

/** Bovenaan de pagina van een teamsjabloon: wat dit is, en wat je eraan kunt doen. De tekst eronder bewerk je gewoon. */
export function TeamSjabloonBanner({ id, naam, team, kenmerk, magAanpassen, magWeg }: { id: string; naam: string; team: string; kenmerk: TeamSjabloonKenmerk; magAanpassen: boolean; magWeg: boolean }) {
  const router = useRouter();
  return (
    <div className="banner info sjab-banner" role="note">
      <LayoutTemplate aria-hidden />
      <p className="grow"><b>{t("teamsjabloon.banner", { team })}</b>{kenmerk.kort && <> · {kenmerk.kort}</>}<br /><span className="muted">{t("teamsjabloon.bannerUitleg")}</span></p>
      {magAanpassen && (
        <Popover label={t("teamsjabloon.instellen")} triggerClassName="btn small" width={320} trigger={t("teamsjabloon.instellen")}>
          {(sluit) => <Instellen id={id} kenmerk={kenmerk} sluit={() => { sluit(); router.refresh(); }} />}
        </Popover>
      )}
      {magWeg && <button type="button" className="btn ghost small" onClick={() => void haalWeg(router, id, naam)}>{t("teamsjabloon.weghalen")}</button>}
    </div>
  );
}

function Instellen({ id, kenmerk, sluit }: { id: string; kenmerk: TeamSjabloonKenmerk; sluit: () => void }) {
  const [kort, setKort] = useState(kenmerk.kort);
  const [datum, setDatum] = useState(kenmerk.datum);
  const [fout, setFout] = useState<string | null>(null);
  const [bezig, setBezig] = useState(false);
  return (
    <form
      className="pop-form"
      onSubmit={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (bezig) return;
        setBezig(true);
        const r = await wijzigTeamSjabloonAction(id, { kort, datum }).catch(mislukt);
        setBezig(false);
        if (r.ok) sluit();
        else setFout(r.error);
      }}
    >
      <UitlegVelden kort={kort} setKort={setKort} datum={datum} setDatum={setDatum} eerst />
      {fout && <p className="pop-note share-error" role="alert">{fout}</p>}
      <button type="submit" className={"btn primary small" + (bezig ? " is-pending" : "")} aria-busy={bezig || undefined}>{t("teamsjabloon.opslaan")}</button>
    </form>
  );
}
