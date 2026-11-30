import "server-only";
import { and, eq, gt, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { feedback, users } from "@/db/schema";
import { resolvedMail } from "./feedback-format";
import { feedbackConfig, issueResolution, listClosedIssues, type GitHubConfig } from "./github";
import { mailConfig, sendMail, type MailConfig } from "./mail";
import { MAIL_LOGO } from "./mail-logo";

/**
 * Mail aan de melder zodra zijn feedback is opgelost: het GitHub-issue is gesloten als "completed" (met de hand of
 * via "Fixes #12" in een commit). De mail noemt wie het oploste (de auteur van de commit) en linkt naar de commit.
 * Issues die als "not planned" of dubbel zijn gesloten krijgen geen mail.
 *
 * Draait elke paar minuten in de server (src/instrumentation.ts). Een regel wordt eerst geclaimd (resolved_mail =
 * sending), zodat twee servers of twee rondes nooit dezelfde mail sturen. Een mislukte mail wordt opnieuw geprobeerd,
 * hooguit MAX_ATTEMPTS keer. Blijft een regel op sending staan (server viel om tijdens het mailen), dan laten we hem
 * staan: liever geen mail dan twee.
 */

/** Feedback ouder dan dit volgen we niet meer. */
const FOLLOW_DAYS = 180;
/** Issues die langer geleden zijn gesloten (bijvoorbeeld al vóór deze functie bestond) krijgen geen mail meer. */
const MAX_AGE_DAYS = 7;
const MAX_ATTEMPTS = 5;

export interface ResolvedRunResult {
  checked: number;
  sent: number;
  skipped: number;
  failed: number;
}

const appUrl = () => (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");

export async function notifyResolvedFeedback(
  opts: { github?: GitHubConfig | null; mail?: MailConfig | null; now?: Date } = {},
): Promise<ResolvedRunResult> {
  const result: ResolvedRunResult = { checked: 0, sent: 0, skipped: 0, failed: 0 };
  const gh = opts.github === undefined ? feedbackConfig() : opts.github;
  const mail = opts.mail === undefined ? mailConfig() : opts.mail;
  if (!gh || !mail) return result;
  const now = opts.now ?? new Date();

  const open = await db
    .select({ id: feedback.id, issueNumber: feedback.issueNumber, createdAt: feedback.createdAt })
    .from(feedback)
    .where(
      and(
        eq(feedback.status, "sent"),
        isNotNull(feedback.issueNumber),
        or(isNull(feedback.resolvedMail), and(eq(feedback.resolvedMail, "failed"), lt(feedback.resolvedMailAttempts, MAX_ATTEMPTS))),
        gt(feedback.createdAt, new Date(now.getTime() - FOLLOW_DAYS * 86_400_000)),
      ),
    );
  if (!open.length) return result;

  const since = new Date(Math.min(...open.map((r) => r.createdAt.getTime())));
  const closed = new Map((await listClosedIssues(gh, since)).map((i) => [i.number, i]));

  for (const row of open) {
    const issue = closed.get(row.issueNumber!);
    if (!issue) continue;
    result.checked++;
    const closedAt = new Date(issue.closedAt);
    const tooOld = now.getTime() - closedAt.getTime() > MAX_AGE_DAYS * 86_400_000;
    if (issue.stateReason !== "completed" || tooOld) {
      await db
        .update(feedback)
        .set({ resolvedMail: "skipped", resolvedMailError: tooOld ? "te lang geleden gesloten" : `gesloten als ${issue.stateReason ?? "onbekend"}` })
        .where(and(eq(feedback.id, row.id), or(isNull(feedback.resolvedMail), eq(feedback.resolvedMail, "failed"))));
      result.skipped++;
      continue;
    }

    // Claimen: alleen wie de regel van leeg/failed naar sending zet, mag mailen.
    const [claimed] = await db
      .update(feedback)
      .set({ resolvedMail: "sending", resolvedAt: closedAt, resolvedMailAttempts: sql`${feedback.resolvedMailAttempts} + 1` })
      .where(and(eq(feedback.id, row.id), or(isNull(feedback.resolvedMail), and(eq(feedback.resolvedMail, "failed"), lt(feedback.resolvedMailAttempts, MAX_ATTEMPTS)))))
      .returning({ id: feedback.id, kind: feedback.kind, title: feedback.title, issueUrl: feedback.issueUrl, userId: feedback.userId });
    if (!claimed) continue;

    try {
      const [user] = await db.select({ email: users.email, name: users.name, active: users.active }).from(users).where(eq(users.id, claimed.userId));
      if (!user?.active || !user.email.includes("@")) {
        await db.update(feedback).set({ resolvedMail: "skipped", resolvedMailError: "melder niet actief of zonder e-mailadres" }).where(eq(feedback.id, claimed.id));
        result.skipped++;
        continue;
      }
      const how = await issueResolution(gh, row.issueNumber!);
      const message = resolvedMail({
        name: user.name,
        kind: claimed.kind,
        title: claimed.title,
        reference: `hb-${claimed.id.slice(0, 8)}`,
        issueUrl: claimed.issueUrl ?? `https://github.com/${gh.repo}/issues/${row.issueNumber}`,
        resolvedBy: how.by,
        commitUrl: how.commitUrl,
        commitSha: how.commitSha,
        commitMessage: how.commitMessage,
        appUrl: appUrl(),
      });
      await sendMail(mail, { to: user.email, ...message, inlineImages: [MAIL_LOGO] });
      await db.update(feedback).set({ resolvedMail: "sent", resolvedMailError: null }).where(eq(feedback.id, claimed.id));
      result.sent++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await db.update(feedback).set({ resolvedMail: "failed", resolvedMailError: msg.slice(0, 500) }).where(eq(feedback.id, claimed.id));
      console.error(`Mail over opgeloste feedback ${claimed.id} mislukt:`, msg);
      result.failed++;
    }
  }
  return result;
}
