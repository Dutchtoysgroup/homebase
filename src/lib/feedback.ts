import "server-only";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { feedback } from "@/db/schema";
import pkg from "../../package.json";
import { AccessError, type CurrentUser } from "./access";
import {
  cleanRoute,
  cleanText,
  cleanTitle,
  describeUserAgent,
  FEEDBACK_KIND_IDS,
  FEEDBACK_KINDS,
  FEEDBACK_LIMITS as L,
  issueBody,
  NOT_CONFIGURED,
  platformName,
  type FeedbackKind,
} from "./feedback-format";
import { createIssue, feedbackConfig, GitHubError } from "./github";

/**
 * Feedback uit de app (knop in de zijbalk) en de API/MCP (tool send_feedback): wordt een issue in de GitHub-repo.
 * Zelfde controles voor beide ingangen: ingelogd en actief, lengtes, limiet per gebruiker, platte tekst.
 */

/** Fout die de gebruiker te zien krijgt, met een HTTP-status voor de API. */
export class FeedbackError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const feedbackInput = z.object({
  kind: z.enum(FEEDBACK_KIND_IDS as [FeedbackKind, ...FeedbackKind[]], { error: "Kies een soort: bug, functieverzoek (feature) of anders (other)." }).describe("bug = iets werkt niet, feature = functieverzoek, other = anders"),
  title: z
    .string()
    .trim()
    .min(L.titleMin, `Geef een titel van minstens ${L.titleMin} tekens.`)
    .max(L.title, `De titel mag hooguit ${L.title} tekens zijn.`)
    .describe("Korte samenvatting in één regel"),
  description: z
    .string()
    .max(L.description, `De omschrijving mag hooguit ${L.description} tekens zijn.`)
    .optional()
    .describe("Wat er gebeurde of wat je zou willen (platte tekst)"),
  page: z.string().max(500).optional().describe("Pad van de pagina waar het over gaat, bijvoorbeeld /p/<id>"),
});
export type FeedbackInput = z.input<typeof feedbackInput>;

/** Wat de app zelf meegeeft (de API kent dit niet). */
export interface FeedbackClient {
  via: "web" | "desktop" | "api";
  userAgent?: string | null;
  desktopVersion?: string | null;
  platform?: string | null;
}

export function feedbackEnabled() {
  return feedbackConfig() !== null;
}

export async function sendFeedback(user: CurrentUser, raw: FeedbackInput, client: FeedbackClient) {
  if (!user.active) throw new AccessError("Je account staat uit.");
  const parsed = feedbackInput.safeParse(raw);
  if (!parsed.success) throw new FeedbackError(parsed.error.issues[0]?.message ?? "Ongeldige invoer.", 400);
  const input = parsed.data;
  const title = cleanTitle(input.title);
  if (title.length < L.titleMin) throw new FeedbackError(`Geef een titel van minstens ${L.titleMin} tekens.`, 400);

  const cfg = feedbackConfig();
  if (!cfg) throw new FeedbackError(NOT_CONFIGURED, 503);

  // Eerst de regel vastleggen, dan tellen: zo telt een tweede verzoek dat tegelijk binnenkomt ook mee.
  const [row] = await db
    .insert(feedback)
    .values({ userId: user.id, kind: input.kind, title, via: client.via })
    .returning({ id: feedback.id });
  const [count] = await db
    .select({
      hour: sql<number>`count(*) filter (where ${feedback.createdAt} > now() - interval '1 hour')::int`,
      day: sql<number>`count(*)::int`,
    })
    .from(feedback)
    .where(and(eq(feedback.userId, user.id), ne(feedback.status, "failed"), gt(feedback.createdAt, sql`now() - interval '1 day'`)));
  if (count.hour > L.perHour || count.day > L.perDay) {
    await db.delete(feedback).where(eq(feedback.id, row.id));
    throw new FeedbackError(
      count.hour > L.perHour
        ? `Je hebt het afgelopen uur al ${L.perHour} keer feedback gestuurd. Probeer het over een uur nog eens.`
        : `Je hebt vandaag al ${L.perDay} keer feedback gestuurd. Probeer het morgen nog eens.`,
      429,
    );
  }

  const kind = FEEDBACK_KINDS[input.kind];
  const body = issueBody(cleanText(input.description ?? ""), {
    kind: input.kind,
    reporter: user.name,
    reference: `hb-${row.id.slice(0, 8)}`,
    route: cleanRoute(input.page),
    serverVersion: pkg.version,
    via: client.via,
    desktopVersion: client.desktopVersion?.replace(/[^\d.]/g, "").slice(0, 20) || null,
    platform: platformName(client.platform),
    browser: describeUserAgent(client.userAgent),
    // Wat de melder uitprobeert in Homebase Labs, uit de server (niet uit het formulier).
    labs: [...(await (await import("./labs")).labsVoor(user).catch(() => new Set<string>()))],
  });

  try {
    const issue = await createIssue(cfg, { title, body, labels: [{ name: kind.ghLabel, color: kind.color, description: kind.ghDescription }] });
    await db.update(feedback).set({ status: "sent", issueNumber: issue.number, issueUrl: issue.url }).where(eq(feedback.id, row.id));
    return { id: row.id, number: issue.number, url: issue.url };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.update(feedback).set({ status: "failed", error: message.slice(0, 500) }).where(eq(feedback.id, row.id));
    console.error("Feedback naar GitHub mislukt:", message);
    if (e instanceof GitHubError && (e.status === 401 || e.status === 403 || e.status === 404)) {
      throw new FeedbackError("De koppeling met GitHub werkt niet (de sleutel is ongeldig of verlopen). Laat het de beheerder weten.", 502);
    }
    throw new FeedbackError("Je feedback kon niet bij GitHub worden afgeleverd. Probeer het zo nog eens.", 502);
  }
}
