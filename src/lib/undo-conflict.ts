import { dagInfo } from "./datum";
import { t } from "./teksten";

/** Wie een veld wijzigde nadat jij dat deed (`laterChange` in activity.ts). */
export interface LaterChange {
  by: string;
  /** ISO. */
  at: string;
  /** Jij zelf, bijvoorbeeld in een ander tabblad. */
  mine: boolean;
}

/** "om 14:10", "gisteren om 14:10" of "op do 24 dec om 14:10", in Amsterdam. */
export function wanneerInZin(at: string, today?: string): string {
  const info = dagInfo(at, { today, tijd: false, inZin: true });
  if (!info) return "";
  const tijd = info.time ? t("ongedaanBord.omTijd", { tijd: info.time }) : "";
  if (info.rel === "vandaag") return tijd;
  return `${info.rel ? info.text : t("ongedaanBord.opDag", { dag: info.text })} ${tijd}`.trim();
}

/** "Kim wijzigde dit om 14:10; niet teruggezet". */
export function conflictTekst(c: LaterChange, today?: string): string {
  const wanneer = wanneerInZin(c.at, today);
  return c.mine ? t("ongedaanBord.conflictZelf", { wanneer }) : t("ongedaanBord.conflictWie", { wie: c.by, wanneer });
}
