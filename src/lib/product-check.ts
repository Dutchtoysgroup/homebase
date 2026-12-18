import "server-only";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { productReviews } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { storedDoc } from "./api/content";
import { can } from "./permissions";
import { compareClaims, productClaims } from "./product-claims";
import { t } from "./teksten";
import { extractText } from "./yjs-text";

export const documentPair = z.object({ leftId: z.uuid(), rightId: z.uuid() });
export const reviewInput = documentPair.extend({
  fingerprint: z.string().length(64), verdict: z.enum(["error", "rounding", "variant"]).nullable(),
});

async function source(user: CurrentUser, id: string) {
  const { page, level } = await getPageAccess(user, id);
  if (page.deletedAt || page.kind === "database" || page.archivedAt) throw new AccessError(t("product.kies"));
  const doc = await storedDoc(id);
  try {
    const claims = productClaims(page.title + "\n" + extractText(doc));
    return { claims, allowed: can.comment(level), source: { id, title: page.title, url: "/p/" + id, count: claims.length } };
  } finally { doc.destroy(); }
}

function pairOf(leftId: string, rightId: string) {
  const [firstId, secondId] = [leftId, rightId].sort();
  return { firstId, secondId };
}

export async function compareDocuments(user: CurrentUser, input: z.infer<typeof documentPair>) {
  const { leftId, rightId } = documentPair.parse(input);
  if (leftId === rightId) throw new AccessError(t("product.kies"));
  const [a, b] = await Promise.all([source(user, leftId), source(user, rightId)]);
  const { firstId, secondId } = pairOf(leftId, rightId);
  const reviews = await db.select().from(productReviews)
    .where(and(eq(productReviews.firstId, firstId), eq(productReviews.secondId, secondId)));
  const verdicts = new Map(reviews.map(r => [r.fingerprint, r.verdict]));
  const conflicts = compareClaims(a.claims, b.claims).map(({ attribute, left, right }) => {
    const ordered = leftId === firstId ? [left, right] : [right, left];
    const fingerprint = createHash("sha256").update(JSON.stringify([firstId, secondId, ...ordered])).digest("hex");
    return { attribute, fingerprint, verdict: verdicts.get(fingerprint) ?? null,
      left: { quote: left.quote, literal: left.literal }, right: { quote: right.quote, literal: right.literal } };
  });
  return { left: a.source, right: b.source, canReview: a.allowed && b.allowed, conflicts };
}

export type ProductCheck = Awaited<ReturnType<typeof compareDocuments>>;

export async function reviewProduct(user: CurrentUser, input: z.infer<typeof reviewInput>) {
  const { leftId, rightId, fingerprint, verdict } = reviewInput.parse(input);
  const check = await compareDocuments(user, { leftId, rightId });
  if (!check.canReview || !check.conflicts.some(c => c.fingerprint === fingerprint)) throw new AccessError(t("product.gewijzigd"));
  const { firstId, secondId } = pairOf(leftId, rightId);
  if (verdict) {
    await db.insert(productReviews).values({ firstId, secondId, fingerprint, verdict })
      .onConflictDoUpdate({ target: [productReviews.firstId, productReviews.secondId, productReviews.fingerprint], set: { verdict } });
  } else {
    await db.delete(productReviews).where(and(eq(productReviews.firstId, firstId),
      eq(productReviews.secondId, secondId), eq(productReviews.fingerprint, fingerprint)));
  }
  return { fingerprint, verdict };
}
