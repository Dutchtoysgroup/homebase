/**
 * Achtergrondtaken van de server. Alleen in Node geladen (zie src/instrumentation.ts), nooit in de Edge-runtime.
 * - Automatiseringen met een tijd (src/lib/automations.ts): elke minuut. Uit te zetten met AUTOMATIONS_POLL=off.
 * - Mail als feedback is opgelost (src/lib/feedback-resolved.ts): eerst na een minuut, daarna elke tien minuten.
 *   Uit te zetten met FEEDBACK_MAIL_POLL=off.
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
