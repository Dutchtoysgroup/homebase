import { formatDay } from "./datum";
import { formatRepeat, PRIORITY_NAMES, repeatLabel } from "./notes-model";
import type { Regel, Stuk } from "./invoer-model";
import { t } from "./teksten";

/** Wat de invoerregel zegt over wat hij herkende (bouwsteen F5): de tekst in een chip, "Wordt: …" en de melding erna. */

/** Een ontlede regel zoals hij naar de server gaat: wat de chips lieten zien, wordt ook zo bewaard. */
export interface Opdracht {
  titel: string;
  deadline: string | null;
  prioriteit: "hoog" | "middel" | "laag" | null;
  /** Als regel (FREQ=WEEKLY;…), zoals in de database en de API. */
  herhaling: string | null;
}

export function opdrachtVan(r: Regel): Opdracht {
  return {
    titel: r.titel,
    deadline: r.deadline,
    prioriteit: r.prioriteit ? (PRIORITY_NAMES[r.prioriteit].toLowerCase() as "hoog" | "middel" | "laag") : null,
    herhaling: r.herhaling ? formatRepeat(r.herhaling) : null,
  };
}

/** Wat er herkend is, voor de API: altijd `day` en `priority`; `time` en `repeat` staan er alleen bij als ze er zijn. */
export function herkendVan(r: Regel): { day: string | null; priority: Opdracht["prioriteit"]; time?: string; repeat?: string } {
  const o = opdrachtVan(r);
  return { day: r.dag, priority: o.prioriteit, ...(r.tijd ? { time: r.tijd } : {}), ...(o.herhaling ? { repeat: o.herhaling } : {}) };
}

const klein = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** De dag midden in een zin: "morgen", "vr 25 dec 14:00". */
export const dagTekst = (deadline: string, vandaag: string) => formatDay(deadline, { today: vandaag, inZin: true });

/** De tekst in een chip. */
export function chipTekst(s: Stuk, vandaag: string): string {
  switch (s.soort) {
    case "dag":
      return dagTekst(s.dag!, vandaag);
    case "tijd":
      return s.tijd!;
    case "prioriteit":
      return PRIORITY_NAMES[s.prioriteit!];
    case "herhaling":
      return repeatLabel(s.regel!, s.dag ?? null);
    case "label":
      return s.label!;
    default:
      return s.naam ?? s.tekst;
  }
}

/** Eén rustige zin: "Wordt: Banner checken, morgen 14:00, prioriteit hoog". Leeg als er niets herkend is. */
export function wordtTekst(r: Regel, vandaag: string): string {
  if (!r.stukken.length) return "";
  const delen = [
    r.titel,
    r.deadline ? dagTekst(r.deadline, vandaag) : "",
    r.herhaling ? klein(repeatLabel(r.herhaling, r.deadline)) : "",
    r.prioriteit ? t("chips.prioriteit", { prioriteit: PRIORITY_NAMES[r.prioriteit].toLowerCase() }) : "",
    ...r.labels.map((naam) => t("chips.label", { naam })),
    ...r.stukken.flatMap((s) => (s.soort === "persoon" && s.naam ? [t("chips.voor", { naam: s.naam })] : [])),
  ].filter(Boolean);
  return t("chips.wordt", { wat: delen.join(", ") });
}

/** Waar hij terechtkwam, voor de melding na het toevoegen: "Op morgen 14:00", "Op Mijn dag", "Bij Banner Black Friday". */
export function waarTekst(waar: { deadline?: string | null; mijnDag?: boolean; item?: string | null }, vandaag: string): string {
  if (waar.mijnDag) return t("invoer.opMijnDag");
  if (waar.deadline) return t("invoer.opDag", { dag: dagTekst(waar.deadline, vandaag) });
  return waar.item != null ? t("invoer.bijItem", { item: waar.item || t("item.naamloos") }) : t("invoer.zonderDatum");
}
