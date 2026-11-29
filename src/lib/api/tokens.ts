import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { apiTokens, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "@/lib/access";

/**
 * Persoonlijke API-sleutels. Formaat `hb_` + 43 tekens; opgeslagen als SHA-256. Een sleutel geldt tot hij wordt
 * ingetrokken, of tot het account uitgezet wordt (dat wordt bij elk verzoek opnieuw gecontroleerd).
 */
const MAX_PER_USER = 20;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createApiToken(user: CurrentUser, name: string): Promise<{ token: string; id: string }> {
  if (!user.active) throw new AccessError();
  const clean = name.trim().slice(0, 80) || "API-sleutel";
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, user.id), isNull(apiTokens.revokedAt)));
  if (count >= MAX_PER_USER) throw new AccessError(`Je hebt al ${MAX_PER_USER} sleutels. Trek er eerst een in.`);
  const token = `hb_${randomBytes(32).toString("base64url")}`;
  const [row] = await db
    .insert(apiTokens)
    .values({ userId: user.id, name: clean, prefix: token.slice(0, 9), tokenHash: hash(token) })
    .returning({ id: apiTokens.id });
  return { token, id: row.id };
}

export async function listApiTokens(user: CurrentUser) {
  return db
    .select({ id: apiTokens.id, name: apiTokens.name, prefix: apiTokens.prefix, createdAt: apiTokens.createdAt, lastUsedAt: apiTokens.lastUsedAt })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, user.id), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.createdAt));
}

export async function revokeApiToken(user: CurrentUser, id: string) {
  await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, user.id), isNull(apiTokens.revokedAt)));
}

/** De gebruiker achter een sleutel uit een `Authorization: Bearer`-kop, of null. */
export async function userFromBearer(header: string | null): Promise<CurrentUser | null> {
  // OAuth-toegangssleutel van een gekoppelde app (Claude-connector), zie src/lib/oauth.ts.
  const oauth = header?.match(/^Bearer\s+(hbo_[A-Za-z0-9_-]{43})$/)?.[1];
  if (oauth) return (await import("@/lib/oauth")).userFromOAuthToken(oauth);
  const token = header?.match(/^Bearer\s+(hb_[A-Za-z0-9_-]{43})$/)?.[1];
  if (!token) return null;
  const [row] = await db
    .select({ tokenId: apiTokens.id, id: users.id, isAdmin: users.isAdmin, active: users.active, name: users.name, email: users.email })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.tokenHash, hash(token)), isNull(apiTokens.revokedAt)))
    .limit(1);
  if (!row?.active) return null;
  // Laatst gebruikt: hooguit eens per minuut wegschrijven.
  await db
    .update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(apiTokens.id, row.tokenId), or(isNull(apiTokens.lastUsedAt), lt(apiTokens.lastUsedAt, sql`now() - interval '1 minute'`))));
  const { tokenId: _t, ...user } = row;
  return user;
}

/** De gebruiker bij een Marketing-account (platform-MCP), of null als die nog nooit in Homebase is ingelogd. */
export async function userFromMarketingId(marketingId: string): Promise<CurrentUser | null> {
  const row = await db.query.users.findFirst({
    where: eq(users.marketingId, marketingId.toLowerCase()),
    columns: { id: true, isAdmin: true, active: true, name: true, email: true },
  });
  return row?.active ? row : null;
}
