/**
 * Draait één keer bij het starten van de server (Next.js). Start twee achtergrondtaken:
 * - automatiseringen met een tijd (src/lib/automations.ts), elke minuut (uit te zetten met AUTOMATIONS_POLL=off);
 * - de mail als feedback is opgelost (src/lib/feedback-resolved.ts): eerst na een minuut, daarna elke tien minuten.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV !== "test") {
    const { startBackgroundJobs } = await import("./background-jobs");
    startBackgroundJobs();
  }
}
