/**
 * Eén telregel voor "te laat" (F7; MW-15, BO-14, MOB-11). Pure functies, voor de browser, de server en de tests.
 *
 * Te laat = open (niet afgerond en niet gesloten, zoals Geannuleerd) en de deadline ligt vóór vandaag. "Vandaag" is
 * altijd de dag in Nederland (Europe/Amsterdam), ook op een server in een andere tijdzone. Een deadline met een tijd
 * telt per dag: om 15:00 vandaag is nog niet te laat. Bij een looptijd telt de einddatum.
 *
 * Wie "te laat" telt of kleurt (Mijn werk, de kop en de voet van een bordgroep, het bordenoverzicht, het
 * teamoverzicht, de werkblokken, de samenvatting per mail, Notities), gebruikt deze functies.
 */

export const TIJDZONE = "Europe/Amsterdam";

let calendar: Intl.DateTimeFormat | undefined;

/** Vandaag in Nederland, als JJJJ-MM-DD. */
export function vandaagNl(now: Date = new Date()): string {
  calendar ??= new Intl.DateTimeFormat("sv-SE", { timeZone: TIJDZONE });
  return Number.isNaN(now.getTime()) ? now.toString() : calendar.format(now);
}

/**
 * De dag (JJJJ-MM-DD) van een deadline: een datumwaarde uit een kolom (`{ start, end }`, bij een looptijd de einddatum)
 * of al een dag of tijdstip als tekst ("2026-12-15", "2026-12-15T10:00"). Anders null.
 */
export function deadlineDag(value: unknown): string | null {
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
  if (!value || typeof value !== "object") return null;
  const v = value as { start?: unknown; end?: unknown };
  const day = typeof v.end === "string" && v.end ? v.end : typeof v.start === "string" ? v.start : null;
  return day && /^\d{4}-\d{2}-\d{2}/.test(day) ? day.slice(0, 10) : null;
}

/** Is dit te laat? `afgerond`: klaar of gesloten (een afgerond item is nooit te laat). */
export function isTeLaat(deadline: unknown, vandaag: string, afgerond = false): boolean {
  if (afgerond) return false;
  const dag = deadlineDag(deadline);
  return dag !== null && dag < vandaag;
}

/** Hoeveel er te laat zijn, met dezelfde regel. */
export function telTeLaat<T>(lijst: readonly T[], vandaag: string, van: (x: T) => { deadline: unknown; afgerond?: boolean }): number {
  let n = 0;
  for (const x of lijst) {
    const { deadline, afgerond } = van(x);
    if (isTeLaat(deadline, vandaag, afgerond)) n++;
  }
  return n;
}
