/**
 * Achtergrondtaken van de server. Alleen in Node geladen (zie src/instrumentation.ts), nooit in de Edge-runtime.
 * - Automatiseringen met een tijd (src/lib/automations.ts): elke minuut. Uit te zetten met AUTOMATIONS_POLL=off.
 * - Mail als feedback is opgelost (src/lib/feedback-resolved.ts): eerst na een minuut, daarna elke tien minuten.
 *   Uit te zetten met FEEDBACK_MAIL_POLL=off.
 * - Herinneringen en overzichtsmails (src/lib/digest.ts): elk kwartier. Uit te zetten met REMINDERS_POLL=off.
 * - Persoonlijke herinneringen op taken, notities en items (src/lib/reminders.ts): elke minuut. Ook uit met
 *   REMINDERS_POLL=off. In dezelfde ronde: meldingen die van later terugkomen (Inbox naar nul, src/lib/inbox-nul.ts).
 * - Meldingen per mail, gebundeld (src/lib/notification-mail.ts, R12): elke minuut. Uit te zetten met
 *   NOTIFICATION_MAIL=off.
 * - Paginageschiedenis (src/lib/versions.ts): versies ouder dan 90 dagen opruimen, eens per zes uur.
 * - Werkindex (src/lib/werkindex.ts): elke nacht tussen 03:00 en 04:00 opnieuw opbouwen en verschillen loggen (R11).
 *   Uit te zetten met WORK_INDEX_CHECK=off.
 * - Stille borden (src/lib/board-owner.ts, R40): elk uur, alleen overdag; de eigenaar krijgt één keer de vraag
 *   "Archiveren?" als een bord 90 dagen niet is bijgewerkt. Uit te zetten met STALE_BOARDS=off.
 */

/** Herhaal een taak; sla een ronde over als de vorige nog loopt. */
function every(ms: number, firstAfter: number, task: () => Promise<void>) {
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await task();
    } finally {
      busy = false;
    }
  };
  setTimeout(run, firstAfter).unref?.();
  setInterval(run, ms).unref?.();
}

export function startBackgroundJobs() {
  if (process.env.AUTOMATIONS_POLL !== "off") {
    every(60_000, 20_000, async () => {
      try {
        const { runScheduledAutomations } = await import("./lib/automations");
        const r = await runScheduledAutomations();
        if (r.ran) console.log(`Automatiseringen met een tijd: ${r.ran} uitgevoerd.`);
      } catch (e) {
        console.error("Automatiseringen met een tijd mislukt:", e instanceof Error ? e.message : e);
      }
    });
  }
  // Herinneringen bij deadlines en overzichtsmails (src/lib/digest.ts): elk kwartier, pas vanaf 8 uur. Uit met REMINDERS_POLL=off.
  if (process.env.REMINDERS_POLL !== "off") {
    every(15 * 60_000, 90_000, async () => {
      try {
        const { runReminders } = await import("./lib/digest");
        const r = await runReminders();
        if (r.reminders || r.mails || r.failed) console.log(`Herinneringen: ${r.reminders} melding(en), ${r.mails} mail(s), ${r.failed} mislukt.`);
      } catch (e) {
        console.error("Herinneringen mislukt:", e instanceof Error ? e.message : e);
      }
    });
  }
  // Persoonlijke herinneringen (R8): elke minuut. Ook uit met REMINDERS_POLL=off.
  if (process.env.REMINDERS_POLL !== "off") {
    every(60_000, 30_000, async () => {
      try {
        const { runReminders } = await import("./lib/reminders");
        const r = await runReminders();
        if (r.sent) console.log(`Herinneringen: ${r.sent} melding(en), ${r.mails} mail(s).`);
      } catch (e) {
        console.error("Herinneringen mislukt:", e instanceof Error ? e.message : e);
      }
      // Inbox naar nul: meldingen op later waarvan het moment voorbij is, weer ongelezen (los van de Labs-flag).
      try {
        const { zetTerugVanLater } = await import("./lib/inbox-nul");
        const n = await zetTerugVanLater();
        if (n) console.log(`Terug van later: ${n} melding(en).`);
      } catch (e) {
        console.error("Terug van later mislukt:", e instanceof Error ? e.message : e);
      }
    });
  }
  // Meldingen per mail (R12): elke minuut kijken wat 10 minuten ongelezen bleef; hoogstens één mail per kwartier.
  if (process.env.NOTIFICATION_MAIL !== "off") {
    every(60_000, 45_000, async () => {
      try {
        const { runNotificationMails } = await import("./lib/notification-mail");
        const r = await runNotificationMails();
        if (r.mails || r.failed) console.log(`Meldingenmail: ${r.mails} mail(s) met ${r.notifications} melding(en), ${r.failed} mislukt.`);
      } catch (e) {
        console.error("Meldingenmail mislukt:", e instanceof Error ? e.message : e);
      }
    });
  }
  // Periodiek onderhoud: oude versies, prullenbak (>30d), logboeken, verlopen codes en oude gelezen meldingen opruimen (eens per zes uur).
  every(6 * 3600_000, 5 * 60_000, async () => {
    try {
      const { runDatabaseMaintenance } = await import("./lib/maintenance");
      const r = await runDatabaseMaintenance();
      const total = r.versions + r.automationRuns + r.automationFired + r.sentLog + r.presence + r.notifications + r.authTokens;
      if (total) {
        console.log(
          `Database-onderhoud: ${r.versions} versie(s), ${r.automationRuns} log(s), ${r.notifications} oude melding(en), ${r.presence} aanwezigheid, ${r.sentLog} verzendlog(s), ${r.authTokens} verlopen code(s) opgeruimd.`,
        );
      }
    } catch (e) {
      console.error("Database-onderhoud mislukt:", e instanceof Error ? e.message : e);
    }
  });
  // Werkindex: elk uur kijken of het 03:00 is; dan opnieuw opbouwen en verschillen loggen (R11).
  if (process.env.WORK_INDEX_CHECK !== "off") {
    every(3600_000, 10 * 60_000, async () => {
      try {
        const { runNightlyWorkIndexCheck } = await import("./lib/werkindex");
        await runNightlyWorkIndexCheck();
      } catch (e) {
        console.error("Controle van de werkindex mislukt:", e instanceof Error ? e.message : e);
      }
    });
  }
  // Stille borden (R40): elk uur, maar alleen tussen 9 en 17 uur (geen pushmelding midden in de nacht).
  if (process.env.STALE_BOARDS !== "off") {
    every(3600_000, 15 * 60_000, async () => {
      const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Europe/Amsterdam", hour: "2-digit", hour12: false }));
      if (hour < 9 || hour >= 17) return;
      try {
        const { runStaleBoardCheck } = await import("./lib/board-owner");
        const r = await runStaleBoardCheck();
        if (r.sent) console.log(`Stille borden: ${r.sent} eigenaar(s) gevraagd om te archiveren.`);
      } catch (e) {
        console.error("Controle op stille borden mislukt:", e instanceof Error ? e.message : e);
      }
    });
  }
  if (process.env.FEEDBACK_MAIL_POLL !== "off") {
    every(10 * 60_000, 60_000, async () => {
      try {
        const { notifyResolvedFeedback } = await import("./lib/feedback-resolved");
        const r = await notifyResolvedFeedback();
        if (r.sent || r.failed) console.log(`Opgeloste feedback: ${r.sent} mail(s) verstuurd, ${r.failed} mislukt.`);
      } catch (e) {
        console.error("Controle op opgeloste feedback mislukt:", e instanceof Error ? e.message : e);
      }
    });
  }
}
