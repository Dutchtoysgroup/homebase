/**
 * Eén rijsysteem (docs/ux-visie.md 3.1, bouwsteen F1; audit 4.1, MW-4, MW-6, FU-1, MOB-1).
 *
 * Een rij is een CSS-grid met vaste vakken (zie `.rij` in globals.css):
 *
 *   vinkje | titel met context eronder | status | datum | acties
 *
 * Elk vak heeft een vaste breedte, ook als het leeg is of de knoppen pas bij hover verschijnen. Daardoor staan datums
 * in elke rij op dezelfde plek en verspringt er niets bij hover, laden, een tijdelijke (optimistische) rij of het
 * skelet. Zet de klassen op je eigen elementen (`rij`, `rij-vink`, `rij-hoofd`, `rij-status`, `rij-datum` of
 * `rij-datum-plek`, `rij-acties`, `rij-onder` voor wat de hele breedte krijgt, zoals subitems) of gebruik de
 * onderdelen hieronder. Knoppen in `rij-acties` hebben één tikdoelmaat: `--tik`, 44px op een touchscherm.
 *
 * Alleen opmaak, geen gedrag: werkt in server- en clientcomponenten.
 */
import { dagInfo, dayClass, type DagOpties, type DagWaarde } from "@/lib/datum";
import { t } from "@/lib/teksten";

/**
 * De datum in het datumvak, in de vaste notatie (`formatDay`). Rood als een open deadline voorbij is; geef
 * `deadline={false}` mee bij een tijdstempel (bewerkt, gearchiveerd). Geef `today` mee als de server hem tekent.
 */
export function RijDatum({ value, deadline = true, open = true, className, title, ...opties }: {
  value: DagWaarde;
  deadline?: boolean;
  open?: boolean;
  className?: string;
  title?: string;
} & DagOpties) {
  const info = dagInfo(value, opties);
  if (!info) return null;
  const late = deadline && open && info.late;
  return (
    <time className={dayClass(info, { deadline, open }) + (className ? ` ${className}` : "")} dateTime={info.time ? `${info.day}T${info.time}` : info.day} title={title}>
      {info.text}
      {late && <span className="sr-only"> ({t("datum.teLaat")})</span>}
    </time>
  );
}

const BREEDTES = ["62%", "48%", "71%", "55%", "66%", "43%"];
const CONTEXT = ["34%", "26%", "30%", "22%", "38%", "28%"];

/**
 * Eén rij als skelet, in hetzelfde raster en met dezelfde hoogte als een echte rij: zo valt de inhoud straks op zijn
 * plek. `className` voor de lijst-eigen klasse (bijvoorbeeld "mw-row" in Mijn werk), `n` voor wisselende breedtes.
 */
export function RijSkelet({ n = 0, className, vink = true, status = true, context = true }: { n?: number; className?: string; vink?: boolean; status?: boolean; context?: boolean }) {
  const bone = (w: string) => <span className="skeleton" style={{ width: w }} />;
  return (
    <li className={"rij rij-skelet" + (className ? ` ${className}` : "")} aria-hidden>
      {vink && <span className="rij-vink rij-skelet-vink" />}
      <span className="rij-hoofd">
        {bone(BREEDTES[n % BREEDTES.length]!)}
        {context && bone(CONTEXT[n % CONTEXT.length]!)}
      </span>
      {status && n % 3 !== 1 ? <span className="rij-status skeleton rij-skelet-status" /> : null}
      <span className="rij-datum-plek skeleton rij-skelet-datum" />
      <span className="rij-acties" />
    </li>
  );
}

/** Een lijst skeletrijen, voor een laadscherm (`loading.tsx`) of terwijl een lijst ophaalt. */
export function RijSkeletLijst({ rows = 5, className = "mw-list", rijClassName = "mw-row", vink, status, context }: {
  rows?: number;
  className?: string;
  rijClassName?: string;
  vink?: boolean;
  status?: boolean;
  context?: boolean;
}) {
  return (
    <ul className={"rij-lijst " + className} aria-busy="true" aria-label={t("rij.laden")}>
      {Array.from({ length: rows }, (_, n) => (
        <RijSkelet key={n} n={n} className={rijClassName} vink={vink} status={status} context={context} />
      ))}
    </ul>
  );
}
