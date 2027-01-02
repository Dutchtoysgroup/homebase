import "./upgrade.css";
import { BloodDownload } from "@/components/BloodDownload";
import { GEHEUGEN, GROOTTE, minder, REKENTIJD, START, WISSEL, type Meting } from "@/lib/blood-metingen";
import { latestDesktopRelease } from "@/lib/desktop";
import { t } from "@/lib/teksten";
import { Race } from "./Race";
import { InBeeld } from "./InBeeld";

export const metadata = { title: t("upgrade.titel") };
export const revalidate = 600;

const nl = (n: number, digits?: number) => n.toLocaleString("nl-NL", { minimumFractionDigits: digits, maximumFractionDigits: 2 });
const FEATURES = ["updates", "meldingen", "timer", "toets", "inloggen", "versie"] as const;

/** Twee staven per meting, met naam en waarde erbij; grijs is Electron, rood is Blood. */
function Bars({ rows, unit, digits }: { rows: { label: string; m: Meting }[]; unit: string; digits?: number }) {
  const max = Math.max(...rows.map((r) => r.m.electron));
  return (
    <InBeeld className="up-bars">
      {rows.map(({ label, m }) => (
        <figure key={label}>
          <figcaption>{label} <b>−{minder(m)}%</b></figcaption>
          {(["electron", "blood"] as const).map((app) => (
            <div key={app} className="up-bar" data-app={app} title={`${t(`upgrade.${app}`)}: ${nl(m[app], digits)} ${unit}`}>
              <span>{t(`upgrade.${app}`)}</span>
              <span className="up-track"><i style={{ width: `${(m[app] / max) * 100}%` }} /></span>
              <span className="up-value">{nl(m[app], digits)} {unit}</span>
            </div>
          ))}
        </figure>
      ))}
    </InBeeld>
  );
}

export default async function UpgradePage() {
  const release = await latestDesktopRelease();
  // Op schaal: de oppervlakte is de grootte, dus de zijde gaat met de wortel.
  const side = Math.sqrt(GROOTTE.download.blood / GROOTTE.download.electron) * 100;
  const table: [string, Meting, string, number?][] = [
    [t("upgrade.cijfers.download"), GROOTTE.download, "MB"],
    [t("upgrade.cijfers.app"), GROOTTE.app, "MB"],
    [t("upgrade.cijfers.venster"), START.venster, "s", 2],
    [t("upgrade.cijfers.inhoud"), START.inhoud, "s", 2],
    [t("upgrade.cijfers.klaar"), START.klaar, "s", 2],
    [t("upgrade.cijfers.traagst"), START.traagst, "s", 2],
    [t("upgrade.cijfers.wissel"), WISSEL, "s", 2],
    [t("upgrade.geheugen.open"), GEHEUGEN.open, "MB"],
    [t("upgrade.geheugen.wissels"), GEHEUGEN.wissels, "MB"],
    [t("upgrade.geheugen.rust"), GEHEUGEN.rust, "MB"],
    [t("upgrade.rekentijd.start"), REKENTIJD.start, "s", 2],
    [t("upgrade.rekentijd.wissels"), REKENTIJD.wissels, "s", 2],
    [t("upgrade.rekentijd.gpu"), REKENTIJD.gpu, "s", 2],
  ];
  return (
    <article className="page page-plain upgrade">
      <header className="up-hero">
        <div>
          <p className="up-name">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/blood/icon-192.png" alt="" width={44} height={44} /> {t("blood.naam")}
          </p>
          <h1>{t("upgrade.kop")}</h1>
          <p>{t("upgrade.intro")}</p>
          <BloodDownload release={release} />
        </div>
        <figure className="up-scale" style={{ "--side": `${side}%` } as React.CSSProperties}>
          <div className="up-square">
            <span>{t("upgrade.electron")}<b>{nl(GROOTTE.download.electron)} MB</b></span>
          </div>
          <div className="up-dot"><i /><span>{t("upgrade.blood")}<b>{nl(GROOTTE.download.blood)} MB</b></span></div>
          <figcaption>{t("upgrade.schaal")}. {t("upgrade.schaalUitleg")}</figcaption>
        </figure>
      </header>

      <p className="up-end">{t("upgrade.einde")}</p>

      <section>
        <h2>{t("upgrade.start")}</h2>
        <p className="up-lead">{t("upgrade.startUitleg")}</p>
        <Race />
      </section>

      <section className="up-split">
        <div>
          <h2>{t("upgrade.geheugen")}</h2>
          <p className="up-lead">{t("upgrade.geheugenUitleg")}</p>
          <Bars unit="MB" rows={(["open", "wissels", "rust"] as const).map((k) => ({ label: t(`upgrade.geheugen.${k}`), m: GEHEUGEN[k] }))} />
        </div>
        <div>
          <h2>{t("upgrade.rekentijd")}</h2>
          <p className="up-lead">{t("upgrade.rekentijdUitleg")}</p>
          <Bars unit="s" digits={2} rows={(["start", "wissels", "gpu"] as const).map((k) => ({ label: t(`upgrade.rekentijd.${k}`), m: REKENTIJD[k] }))} />
        </div>
      </section>

      <section>
        <h2>{t("upgrade.alles")}</h2>
        <dl className="up-features">
          {FEATURES.map((k) => (
            <div key={k}><dt>{t(`upgrade.alles.${k}`)}</dt><dd>{t(`upgrade.alles.${k}Uitleg`)}</dd></div>
          ))}
        </dl>
      </section>

      <section className="up-steps">
        <h2>{t("upgrade.stappen")}</h2>
        <ol>
          <li><b>{t("upgrade.stap1")}</b> <span>Mac: {t("upgrade.stap1mac")}</span> <span>Windows: {t("upgrade.stap1windows")}</span></li>
          <li><b>{t("upgrade.stap2")}</b> <span>{t("upgrade.stap2uitleg")}</span></li>
          <li><b>{t("upgrade.stap3")}</b> <span>{t("upgrade.stap3uitleg")}</span></li>
        </ol>
        <BloodDownload release={release} />
      </section>

      <section className="up-notes">
        <h2>{t("upgrade.weten")}</h2>
        <p>{t("upgrade.weten.eisen")}</p>
        <p>{t("upgrade.weten.snelheid")}</p>
        <p>{t("upgrade.weten.meting")}</p>
        <details>
          <summary>{t("upgrade.cijfers")}</summary>
          <div className="up-table">
            <table>
              <thead><tr><th scope="col">{t("upgrade.cijfers.wat")}</th><th scope="col">{t("upgrade.electron")}</th><th scope="col">{t("upgrade.blood")}</th></tr></thead>
              <tbody>
                {table.map(([label, m, unit, digits]) => (
                  <tr key={label}><th scope="row">{label}</th><td>{nl(m.electron, digits)} {unit}</td><td>{nl(m.blood, digits)} {unit}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </article>
  );
}
