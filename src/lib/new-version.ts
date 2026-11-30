/**
 * Na een uitrol draait op de server een nieuwe versie. Een venster dat nog open stond (tabblad of desktop-app) heeft
 * de code van de vorige versie: zijn serveracties bestaan dan niet meer ("Server Action … was not found on the
 * server") en opslaan of ophalen mislukt stil. Dit bestand herkent dat en herlaadt één keer, zodat de nieuwe versie
 * laadt. Wat nog niet was opgeslagen, bewaart de editor eerst (zie PageEditor).
 */

const RELOAD_KEY = "hb-chunk-reload";
const listeners = new Set<() => void>();

/** Een fout die betekent dat de server een andere versie draait dan dit venster. */
export function isNewVersionError(reason: unknown): boolean {
  const e = reason as { name?: string; message?: string } | null;
  if (!e) return false;
  return (
    e.name === "UnrecognizedActionError" ||
    /Server Action "[^"]*" was not found on the server|older or newer deployment/.test(e.message ?? "")
  );
}

/** Code die vlak vóór het herladen nog iets moet bewaren (bijvoorbeeld niet-opgeslagen tekst). */
export function beforeNewVersionReload(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Herlaadt het venster, maar hooguit eens per 30 seconden (geen herlaadlus als er echt iets stuk is). */
export function reloadForNewVersion(): boolean {
  if (typeof window === "undefined") return false;
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
  if (Date.now() - last < 30_000) return false;
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* bewaren mag het herladen niet tegenhouden */
    }
  }
  window.location.reload();
  return true;
}

/** Versie van de code in dit venster (gezet bij het bouwen, zie next.config.ts); leeg tijdens ontwikkelen. */
export function clientDeploymentId(): string | null {
  // Bij het bouwen ingevuld (next.config.ts → env), dus in de browser de versie van deze code.
  return process.env.HB_DEPLOYMENT_ID || null;
}
