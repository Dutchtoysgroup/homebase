import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { AccessError, getPageAccess, renamePage, type CurrentUser } from "./access";
import type { Props } from "./db-model";
import { revertPatch, type CellChange, type CellValues, type UndoOutcome } from "./undo-model";

/**
 * Een wijziging uit het itempaneel of aan een titel terugdraaien, zonder dat er een bord open hoeft te staan (F3). De
 * server vergelijkt met wat er nu staat: dezelfde conflictregel als op het bord (`revertPatch`). Schrijven gaat via de
 * gewone weg, met dezelfde rechten als zelf aanpassen. `patch`: wat er terug is, voor het scherm dat nog open staat.
 */
export async function revertFields(user: CurrentUser, change: CellChange): Promise<UndoOutcome & { patch: CellValues | null }> {
  const access = await getPageAccess(user, change.rowId);
  const [now] = await db.select({ title: pages.title, props: pages.props }).from(pages).where(and(eq(pages.id, change.rowId), isNull(pages.deletedAt)));
  if (!now) throw new AccessError("Dit staat in de prullenbak of bestaat niet meer.");
  const r = revertPatch({ title: now.title, props: (now.props as Props | null) ?? {} }, change);
  if (r.patch) {
    if (access.page.kind === "row") await (await import("./databases")).updateRow(user, change.rowId, { ...(r.patch.title !== undefined ? { title: r.patch.title } : {}), props: r.patch.props }, { via: "terugzetten" });
    else if (r.patch.title !== undefined) await renamePage(user, change.rowId, r.patch.title);
  }
  return { restored: r.restored, skipped: r.skipped, conflicts: r.conflicts, patch: r.patch };
}
