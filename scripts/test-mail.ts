// Stuurt een voorbeeld van de mail "Je feedback is opgelost" naar één adres, met de mailinstellingen uit de omgeving
// (MAIL_GRAPH_* of SMTP_*, zie src/lib/mail.ts). Als voorbeeldcommit dient de laatste commit op main.
//
//   node --env-file-if-exists=.env.local --experimental-strip-types scripts/test-mail.ts iemand@dutchtoysgroup.com
// Alleen bekijken, zonder te versturen: --preview schrijft de HTML naar mail-preview.html.
import { mailConfig, sendMail } from "../src/lib/mail.ts";
import { resolvedMail } from "../src/lib/feedback-format.ts";
import { MAIL_LOGO } from "../src/lib/mail-logo.ts";

const preview = process.argv.includes("--preview");
const to = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "";
if (!preview && !to.includes("@")) {
  console.error("Gebruik: scripts/test-mail.ts <e-mailadres>");
  process.exit(1);
}
const cfg = mailConfig();
if (!preview && !cfg) {
  console.error("Geen mailinstellingen: zet MAIL_GRAPH_TENANT_ID/_CLIENT_ID/_CLIENT_SECRET of SMTP_HOST (en verder).");
  process.exit(1);
}

let commit = {
  sha: "960cc43" as string | null,
  url: "https://github.com/Dutchtoysgroup/homebase/commit/960cc43" as string | null,
  by: "Sven Dijk",
  message: "Mail aan de melder als feedback is opgelost (1.8.0)" as string | null,
};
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
if (preview) {
  const fs = await import("node:fs");
  fs.writeFileSync("mail-preview.html", mail.html.replace("cid:homebase-logo", `data:image/png;base64,${MAIL_LOGO.base64}`));
  console.log("Voorbeeld geschreven naar mail-preview.html.");
  process.exit(0);
}
await sendMail(cfg!, { to, subject: `[Test] ${mail.subject}`, text: mail.text, html: mail.html, inlineImages: [MAIL_LOGO] });
console.log(`Testmail verstuurd naar ${to} via ${cfg!.via}, van ${cfg!.from}.`);
