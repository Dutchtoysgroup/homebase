import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, pages, spaces } from "@/db/schema";
import { AccessError, getPageAccess, getSpaceAccess, type CurrentUser } from "./access";
import { viaApi } from "./api-scope";
import { can } from "./permissions";

/**
 * R32: een ruimte of bord "niet beschikbaar via API/MCP" maken. Mag wie de ruimte of het bord beheert (bij een bord
 * ook de eigenaar). Via de API kan het alleen dicht; weer openzetten kan alleen in Homebase zelf, zodat een
 * AI-assistent zichzelf nooit toegang geeft.
 */

const REOPEN_IN_APP = "Weer beschikbaar maken kan alleen in Homebase zelf.";

export async function setSpaceApiBlocked(user: CurrentUser, spaceId: string, blocked: boolean) {
  if (viaApi() && !blocked) throw new AccessError(REOPEN_IN_APP);
  const access = await getSpaceAccess(user, spaceId);
  if (!can.manage(access.level)) throw new AccessError("Alleen wie de ruimte beheert, mag dit aanpassen.");
  if (access.space.apiBlocked !== blocked) {
    await db.update(spaces).set({ apiBlocked: blocked }).where(eq(spaces.id, spaceId));
    await db.insert(auditLog).values({ actorId: user.id, action: blocked ? "ruimte.api.dicht" : "ruimte.api.open", spaceId, details: {} });
  }
  return { spaceId, apiBlocked: blocked };
}

export async function setBoardApiBlocked(user: CurrentUser, databaseId: string, blocked: boolean) {
  if (viaApi() && !blocked) throw new AccessError(REOPEN_IN_APP);
  const access = await getPageAccess(user, databaseId);
  if (access.page.kind !== "database") throw new AccessError("Dit kan alleen bij een bord of database.");
  const owner = (access.page.ownerId ?? access.page.createdBy) === user.id;
  if (!owner && !can.manage(access.level)) throw new AccessError("Alleen de eigenaar en wie volledige toegang heeft, mogen dit aanpassen.");
  if (access.page.apiBlocked !== blocked) {
    await db.update(pages).set({ apiBlocked: blocked }).where(eq(pages.id, databaseId));
    await db.insert(auditLog).values({ actorId: user.id, action: blocked ? "bord.api.dicht" : "bord.api.open", pageId: databaseId, details: {} });
  }
  return { databaseId, apiBlocked: blocked };
}

/** Is dit bord afgeschermd, zelf of via zijn ruimte (of een pagina erboven)? Voor de melding boven het bord. */
export async function boardApiState(user: CurrentUser, databaseId: string): Promise<{ own: boolean; inherited: boolean }> {
  const access = await getPageAccess(user, databaseId);
  return { own: access.page.apiBlocked, inherited: access.space.apiBlocked || access.ancestors.some((a) => a.apiBlocked) };
}
