/**
 * Draait één keer bij het starten van de server (Next.js). Start de achtergrondtaak die mailt als feedback is
 * opgelost (src/lib/feedback-resolved.ts): eerst na een minuut, daarna elke tien minuten.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV === "test" || process.env.FEEDBACK_MAIL_POLL === "off") return;
  const { notifyResolvedFeedback } = await import("./lib/feedback-resolved");
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await notifyResolvedFeedback();
      if (r.sent || r.failed) console.log(`Opgeloste feedback: ${r.sent} mail(s) verstuurd, ${r.failed} mislukt.`);
    } catch (e) {
      console.error("Controle op opgeloste feedback mislukt:", e instanceof Error ? e.message : e);
    } finally {
      busy = false;
    }
  };
  setTimeout(run, 60_000).unref?.();
  setInterval(run, 10 * 60_000).unref?.();
}
