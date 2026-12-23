import Link from "next/link";
import { requireUser } from "@/lib/session";
import { GIDS_HOE, MONDAY_WOORDEN, WOORDENLIJST, t } from "@/lib/teksten";
import { restartTourAction } from "@/app/actions";
import { PerApparaat } from "@/components/PerApparaat";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Gids" };

/** De gids (R4): van Monday naar Homebase, hoe doe ik…, op je telefoon, en de rondleiding opnieuw. */
export default async function GuidePage() {
  await requireUser();
  return (
    <article className="page page-plain guide">
      <header className="page-head">
        <h1>{t("gids.titel")}</h1>
        <p className="muted">{t("gids.intro")}</p>
        <form action={restartTourAction}>
          <SubmitButton className="btn">{t("gids.rondleiding")}</SubmitButton>
        </form>
      </header>

      <section className="section" aria-labelledby="monday">
        <h2 id="monday">{t("gids.woorden")}</h2>
        <div className="tablewrap">
          <table className="guide-table">
            <thead>
              <tr>
                <th scope="col">{t("gids.kolomMonday")}</th>
                <th scope="col">{t("gids.kolomHomebase")}</th>
                <th scope="col">{t("gids.kolomWaar")}</th>
              </tr>
            </thead>
            <tbody>
              {MONDAY_WOORDEN.map((w) => (
                <tr key={w.monday}>
                  <td className="muted">{w.monday}</td>
                  <th scope="row">{w.homebase}</th>
                  <td><PerApparaat muis={w.waar} touch={w.waarTouch} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-labelledby="hoe">
        <h2 id="hoe">{t("gids.hoe")}</h2>
        <dl className="guide-howto">
          {GIDS_HOE.map((h) => (
            <div key={h.vraag}>
              <dt>{h.vraag}</dt>
              <dd><PerApparaat muis={h.antwoord} touch={h.touch} /></dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="section" aria-labelledby="telefoon">
        <h2 id="telefoon">{t("gids.telefoon")}</h2>
        <p>{t("gids.telefoonUitleg")}</p>
        <ul className="guide-list">
          <li>{t("gids.iphone")}</li>
          <li>{t("gids.android")}</li>
          <li>
            {t("gids.push")} <Link href="/instellingen#push">{t("gids.pushLink")}</Link>
          </li>
        </ul>
      </section>

      <section className="section" aria-labelledby="woorden">
        <h2 id="woorden">{t("gids.woordenlijst")}</h2>
        <dl className="glossary">
          {WOORDENLIJST.map((w) => (
            <div key={w.woord}>
              <dt>{w.woord}</dt>
              <dd>{w.betekenis}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="section" aria-labelledby="hulp">
        <h2 id="hulp">{t("gids.hulp")}</h2>
        <p>{t("gids.hulpTekst")}</p>
      </section>
    </article>
  );
}
