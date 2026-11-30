import { compareVersions } from "./semver";

/**
 * Hoe vaak de desktop-app vraagt om bij te werken (instelling op /instellingen). Bijwerken zelf gaat altijd door:
 * de app downloadt een nieuwe versie op de achtergrond en installeert hem bij het afsluiten. Dit gaat alleen over de
 * melding "Nu herstarten" / "Bijwerken" (src/components/DesktopUpdate.tsx en de systeemmelding in desktop/src/main.ts).
 */
export const UPDATE_REMINDERS = ["elke", "tien", "dagelijks"] as const;
export type UpdateReminder = (typeof UPDATE_REMINDERS)[number];

export const UPDATE_REMINDER_TEXT: Record<UpdateReminder, { label: string; help: string }> = {
  elke: { label: "Bij elke update", help: "Een melding zodra er een nieuwe versie is. Weggeklikt? Dan pas weer bij de volgende versie." },
  tien: { label: "Eens per tien updates", help: "Pas een melding als er tien nieuwe versies zijn sinds je versie of je laatste melding." },
  dagelijks: { label: "Dagelijks", help: "Hooguit één melding per dag zolang er een nieuwere versie is." },
};

/** Hoeveel verschillende versies uit de lijst nieuwer zijn dan `since`. */
export function versionsNewerThan(versions: readonly string[], since: string): number {
  return new Set(versions.filter((v) => v && compareVersions(v, since) > 0)).size;
}

export interface ReminderInput {
  reminder: UpdateReminder;
  /** Versie van de app zelf. */
  current: string;
  /** Bekende uitgebrachte versies (de nieuwste releases, plus wat de app al gedownload heeft). */
  versions: readonly string[];
  /** Laatste versie waarvoor de melding is weggeklikt (bij "elke" en "tien"). */
  dismissed: string | null;
  /** Dag (JJJJ-MM-DD) waarop de melding voor het laatst getoond is (bij "dagelijks"). */
  lastShownDay: string | null;
  today: string;
  /** De melding staat in deze sessie al in beeld: dan niet halverwege laten verdwijnen. */
  shownThisSession: boolean;
}

/** Of de updatemelding nu in beeld hoort. */
export function shouldShowUpdate(i: ReminderInput): boolean {
  if (versionsNewerThan(i.versions, i.current) === 0) return false;
  if (i.reminder === "dagelijks") return i.shownThisSession || i.lastShownDay !== i.today;
  const since = i.dismissed && compareVersions(i.dismissed, i.current) > 0 ? i.dismissed : i.current;
  return versionsNewerThan(i.versions, since) >= (i.reminder === "tien" ? 10 : 1);
}
