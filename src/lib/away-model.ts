import { t } from "./teksten";

/** "15 dec" (met jaar als het niet dit jaar is). Ook in de browser. */
export function shortDay(day: string, today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" })): string {
  const d = new Date(`${day}T12:00:00Z`);
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", timeZone: "UTC" };
  if (day.slice(0, 4) !== today.slice(0, 4)) opts.year = "numeric";
  return d.toLocaleDateString("nl-NL", opts).replace(".", "");
}

/** "afwezig tot 15 dec". */
export const awayLabel = (day: string, today?: string) => t("afwezig.tot", { datum: shortDay(day, today) });
