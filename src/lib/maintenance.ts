import "server-only";
import { and, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  automationFired,
  automationRuns,
  desktopLoginCodes,
  notifications,
  oauthCodes,
  oauthTokens,
  pagePresence,
  sentLog,
  ssoTickets,
} from "@/db/schema";
import { purgeExpiredTrash } from "./files";
import { pruneVersions } from "./versions";

/**
 * Periodiek database-onderhoud (eens per 6 uur, vanuit src/background-jobs.ts).
 *
 * Bundelt alle opschoontaken op één rustig moment met een advisory lock (zodat meerdere instanties niet dubbel
 * opruimen), in plaats van elke minuut of elk kwartier volledige tabellen te scannen. Houdt opslag compact en
 * voorkomt onnodige CU-pieken.
 */

export const AUTOMATION_RUNS_KEEP_DAYS = 60;
export const AUTOMATION_FIRED_KEEP_DAYS = 400;
export const SENT_LOG_KEEP_DAYS = 60;
/** Gelezen, niet-bewaarde meldingen na 180 dagen opruimen; ongelezen en bewaarde blijven altijd staan. */
export const READ_NOTIFICATIONS_KEEP_DAYS = 180;
export const EXPIRED_TOKENS_KEEP_DAYS = 30;

export interface MaintenanceSummary {
  skipped: boolean;
  versions: number;
  automationRuns: number;
  automationFired: number;
  sentLog: number;
  presence: number;
  notifications: number;
  authTokens: number;
}

export async function runDatabaseMaintenance(now = new Date()): Promise<MaintenanceSummary> {
  const empty: MaintenanceSummary = {
    skipped: false,
    versions: 0,
    automationRuns: 0,
    automationFired: 0,
    sentLog: 0,
    presence: 0,
    notifications: 0,
    authTokens: 0,
  };

  // Transactionele advisory lock zodat er op één verbinding wordt vergrendeld en automatisch vrijgegeven.
  const summary = await db.transaction(async (tx) => {
    const [lock] = await tx.execute<{ ok: boolean }>(sql`SELECT pg_try_advisory_xact_lock(hashtext('homebase:maintenance')) AS ok`);
    if (!lock?.ok) return { ...empty, skipped: true };

    const runsCut = new Date(now.getTime() - AUTOMATION_RUNS_KEEP_DAYS * 86_400_000);
    const firedCut = new Date(now.getTime() - AUTOMATION_FIRED_KEEP_DAYS * 86_400_000);
    const sentCut = new Date(now.getTime() - SENT_LOG_KEEP_DAYS * 86_400_000);
    const presenceCut = new Date(now.getTime() - 3600_000);
    const notifCut = new Date(now.getTime() - READ_NOTIFICATIONS_KEEP_DAYS * 86_400_000);
    const codeCut = new Date(now.getTime() - 86_400_000);
    const tokenCut = new Date(now.getTime() - EXPIRED_TOKENS_KEEP_DAYS * 86_400_000);

    const [runsDel, firedDel, sentDel, presDel, notifDel, ssoDel, deskDel, ocodeDel, otokDel] = await Promise.all([
      tx.delete(automationRuns).where(lt(automationRuns.at, runsCut)).returning({ id: automationRuns.id }),
      tx.delete(automationFired).where(lt(automationFired.at, firedCut)).returning({ key: automationFired.key }),
      tx.delete(sentLog).where(lt(sentLog.at, sentCut)).returning({ key: sentLog.key }),
      tx.delete(pagePresence).where(lt(pagePresence.seenAt, presenceCut)).returning({ pageId: pagePresence.pageId }),
      tx
        .delete(notifications)
        .where(and(isNotNull(notifications.readAt), isNull(notifications.savedAt), lt(notifications.createdAt, notifCut)))
        .returning({ id: notifications.id }),
      tx.delete(ssoTickets).where(lt(ssoTickets.expiresAt, codeCut)).returning({ jti: ssoTickets.jti }),
      tx.delete(desktopLoginCodes).where(lt(desktopLoginCodes.expiresAt, codeCut)).returning({ h: desktopLoginCodes.codeHash }),
      tx.delete(oauthCodes).where(lt(oauthCodes.expiresAt, codeCut)).returning({ h: oauthCodes.codeHash }),
      tx
        .delete(oauthTokens)
        .where(or(lt(oauthTokens.refreshExpiresAt, tokenCut), and(isNotNull(oauthTokens.revokedAt), lt(oauthTokens.revokedAt, tokenCut))))
        .returning({ id: oauthTokens.id }),
    ]);

    return {
      skipped: false,
      versions: 0,
      automationRuns: runsDel.length,
      automationFired: firedDel.length,
      sentLog: sentDel.length,
      presence: presDel.length,
      notifications: notifDel.length,
      authTokens: ssoDel.length + deskDel.length + ocodeDel.length + otokDel.length,
    };
  });

  if (summary.skipped) return summary;
  const versions = await pruneVersions();
  // Prullenbak ouder dan 30 dagen ook opruimen als niemand /prullenbak opent.
  await purgeExpiredTrash().catch((e) => console.error("Prullenbak opruimen mislukt:", e instanceof Error ? e.message : e));
  return { ...summary, versions };
}
