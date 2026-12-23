import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { getTableColumns, type InferSelectModel, type Table } from "drizzle-orm";
import { AccessError, type CurrentUser } from "./access";
import { t } from "./teksten";

/**
 * Ongedaan maken voor dingen die geen prullenbak hebben: een update, een automatisering, een sjabloon, een focusrecord
 * en een lopende timer. Verwijderen geeft een herstelbon terug: wat er stond, ondertekend door de server en op naam van
 * wie het weghaalde. Met die bon kan precies dat terug, een dag lang. De database hoeft er niets voor te bewaren, en
 * niemand kan met een zelfgemaakte bon iets op andermans naam plaatsen.
 */

const GELDIG_MS = 24 * 3600_000;
const SOORTEN = ["update", "automatisering", "sjabloon", "focus", "timer"] as const;
export type HerstelSoort = (typeof SOORTEN)[number];

const teken = (inhoud: string) => createHmac("sha256", process.env.AUTH_SECRET!).update(`herstel:${inhoud}`).digest("base64url");

/** De bon bij iets wat net weg is. Null als de server geen geheim heeft (dan is er geen Ongedaan maken). */
export function maakBon(user: CurrentUser, soort: HerstelSoort, wat: unknown, now = Date.now()): string | null {
  if (!process.env.AUTH_SECRET) return null;
  const inhoud = deflateRawSync(JSON.stringify({ soort, wie: user.id, tot: now + GELDIG_MS, wat })).toString("base64url");
  return `${inhoud}.${teken(inhoud)}`;
}

/** Wat er op de bon staat; een fout als hij niet klopt, verlopen is of van iemand anders is. */
export function leesBon(user: CurrentUser, bon: string, now = Date.now()): { soort: HerstelSoort; wat: unknown } {
  const [inhoud, handtekening] = bon.split(".");
  if (!process.env.AUTH_SECRET || !inhoud || !handtekening) throw new AccessError(t("herstel.kanNiet"));
  const [a, b] = [Buffer.from(teken(inhoud)), Buffer.from(handtekening)];
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new AccessError(t("herstel.kanNiet"));
  const { soort, wie, tot, wat } = JSON.parse(inflateRawSync(Buffer.from(inhoud, "base64url")).toString()) as { soort: HerstelSoort; wie: string; tot: number; wat: unknown };
  if (wie !== user.id || now > tot || !SOORTEN.includes(soort)) throw new AccessError(t("herstel.kanNiet"));
  return { soort, wat };
}

/** Een rij uit de bon weer klaar voor de database: tijdstippen zijn onderweg tekst geworden. */
export function uitBon<T extends Table>(tabel: T, rij: unknown): InferSelectModel<T> {
  const uit = { ...(rij as Record<string, unknown>) };
  for (const [naam, kolom] of Object.entries(getTableColumns(tabel)))
    if (kolom.dataType.includes("date") && typeof uit[naam] === "string") uit[naam] = new Date(uit[naam] as string);
  return uit as InferSelectModel<T>;
}

/** Zet terug wat er op de bon staat, met dezelfde rechtencontrole als bij het weghalen. */
export async function zetTerug(user: CurrentUser, bon: string): Promise<{ soort: HerstelSoort }> {
  const { soort, wat } = leesBon(user, bon);
  if (soort === "update") await (await import("./comments")).restoreComment(user, wat);
  else if (soort === "automatisering") await (await import("./automations")).restoreAutomation(user, wat);
  else if (soort === "sjabloon") await (await import("./row-templates")).restoreTemplate(user, wat);
  else if (soort === "focus") await (await import("./focus")).restoreFocusRecord(user, wat);
  else await (await import("./time-tracking")).restoreRunningTimer(user, wat);
  return { soort };
}
