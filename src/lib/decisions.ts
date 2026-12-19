import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { comments, decisions, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser, type PageAccess } from "./access";
import { can } from "./permissions";
import { t } from "./teksten";

export const decisionInput = z.object({
  commentId: z.uuid(),
  reason: z.string().trim().min(1, t("besluit.redenMist")).max(2000),
  replacesId: z.uuid().optional(),
});

export async function decisionsForPage(access: PageAccess) {
  const rows = await db.select({ decision: decisions, name: users.name }).from(decisions)
    .innerJoin(users, eq(users.id, decisions.decidedBy))
    .where(eq(decisions.pageId, access.page.id)).orderBy(desc(decisions.createdAt));
  const next = new Map(rows.map(({ decision: d }) => [d.replacesId, d.id]));
  return rows.map(({ decision: d, name }) => ({
    ...d, createdAt: d.createdAt.toISOString(), author: name, replacedBy: next.get(d.id) ?? null,
  }));
}
export type Decision = Awaited<ReturnType<typeof decisionsForPage>>[number];

export async function listDecisions(user: CurrentUser, pageId: string) {
  return decisionsForPage(await getPageAccess(user, pageId));
}

export async function recordDecision(user: CurrentUser, input: z.infer<typeof decisionInput>) {
  const { commentId, reason, replacesId } = decisionInput.parse(input);
  const [source] = await db.select({ pageId: comments.pageId, body: comments.body }).from(comments).where(eq(comments.id, commentId));
  if (!source) throw new AccessError();
  const access = await getPageAccess(user, source.pageId);
  if (!can.edit(access.level) || access.page.deletedAt) throw new AccessError(t("besluit.geenRecht"));
  if (!source.body.trim()) throw new AccessError(t("besluit.geenTekst"));
  if (replacesId) {
    const [old] = await db.select({ id: decisions.id }).from(decisions)
      .where(and(eq(decisions.pageId, source.pageId), eq(decisions.id, replacesId)));
    if (!old) throw new AccessError(t("besluit.verouderd"));
  }
  // De unieke indexen bewaken ook twee gelijktijdige verzoeken om hetzelfde besluit te vervangen.
  const [saved] = await db.insert(decisions).values({
    pageId: source.pageId, commentId, reason, replacesId, body: source.body, decidedBy: user.id,
  }).onConflictDoNothing().returning({ id: decisions.id, pageId: decisions.pageId });
  if (!saved) throw new AccessError(t("besluit.verouderd"));
  return saved;
}
