/**
 * Achtergrondtaken van de server. Alleen in Node geladen (zie src/instrumentation.ts), nooit in de Edge-runtime.
 * - Automatiseringen met een tijd (src/lib/automations.ts): elke minuut. Uit te zetten met AUTOMATIONS_POLL=off.
 * - Mail als feedback is opgelost (src/lib/feedback-resolved.ts): eerst na een minuut, daarna elke tien minuten.
 *   Uit te zetten met FEEDBACK_MAIL_POLL=off.
 * - Herinneringen en overzichtsmails (src/lib/digest.ts): elk kwartier. Uit te zetten met REMINDERS_POLL=off.
 * - Herinneringen op notities en taken (src/lib/note-reminders.ts): elke minuut. Ook uit met REMINDERS_POLL=off.
 * - Paginageschiedenis (src/lib/versions.ts): versies ouder dan 90 dagen opruimen, eens per zes uur.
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
  // Herinneringen op notities en taken (scherm Notities & taken): elke minuut. Ook uit met REMINDERS_POLL=off.
  if (process.env.REMINDERS_POLL !== "off") {
    every(60_000, 30_000, async () => {
      try {
        const { runNoteReminders } = await import("./lib/note-reminders");
        const r = await runNoteReminders();
        if (r.sent) console.log(`Herinneringen op notities en taken: ${r.sent} melding(en), ${r.mails} mail(s).`);
      } catch (e) {
        console.error("Herinneringen op notities en taken mislukt:", e instanceof Error ? e.message : e);
      }
    });
  }
  // Paginageschiedenis: versies ouder dan 90 dagen opruimen, eens per zes uur.
  every(6 * 3600_000, 5 * 60_000, async () => {
    try {
      const { pruneVersions } = await import("./lib/versions");
      const n = await pruneVersions();
      if (n) console.log(`Paginageschiedenis: ${n} oude versie(s) opgeruimd.`);
    } catch (e) {
      console.error("Opruimen van oude versies mislukt:", e instanceof Error ? e.message : e);
    }
  });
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
