// Stuurt een voorbeeld van de mail "Je feedback is opgelost" naar één adres, met de mailinstellingen uit de omgeving
// (MAIL_GRAPH_* of SMTP_*, zie src/lib/mail.ts). Als voorbeeldcommit dient de laatste commit op main.
//
//   node --env-file-if-exists=.env.local --experimental-strip-types scripts/test-mail.ts iemand@dutchtoysgroup.com
import { mailConfig, sendMail } from "../src/lib/mail.ts";
import { resolvedMail } from "../src/lib/feedback-format.ts";

const to = process.argv[2];
if (!to || !to.includes("@")) {
  console.error("Gebruik: scripts/test-mail.ts <e-mailadres>");
  process.exit(1);
}
const cfg = mailConfig();
if (!cfg) {
  console.error("Geen mailinstellingen: zet MAIL_GRAPH_TENANT_ID/_CLIENT_ID/_CLIENT_SECRET of SMTP_HOST (en verder).");
  process.exit(1);
}

let commit = { sha: null as string | null, url: null as string | null, by: "Sven Dijk", message: null as string | null };
try {
  const res = await fetch("https://api.github.com/repos/Dutchtoysgroup/homebase/commits/main", { headers: { "User-Agent": "homebase-test-mail" } });
  if (res.ok) {
    const c = (await res.json()) as { sha: string; html_url: string; commit: { author?: { name?: string }; message?: string } };
    commit = { sha: c.sha, url: c.html_url, by: c.commit.author?.name ?? commit.by, message: c.commit.message?.split("\n")[0] ?? null };
  }
} catch {
  // Zonder voorbeeldcommit gaat de mail ook.
}

const mail = resolvedMail({
  name: "Sven",
  kind: "bug",
  title: "Testmelding: mail als feedback is opgelost",
  reference: "hb-test0000",
  issueUrl: "https://github.com/Dutchtoysgroup/homebase/issues",
  resolvedBy: commit.by,
  commitUrl: commit.url,
  commitSha: commit.sha,
  commitMessage: commit.message,
  appUrl: process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com",
});
await sendMail(cfg, { to, subject: `[Test] ${mail.subject}`, text: mail.text, html: mail.html });
console.log(`Testmail verstuurd naar ${to} via ${cfg.via}, van ${cfg.from}.`);
