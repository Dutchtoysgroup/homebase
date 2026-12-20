import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { itemActivity } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { t } from "./teksten";

/**
 * Besluit 13 (docs/ux-visie.md 3.1 F3): een batchkenmerk op het activiteitenlog. Alles wat binnen
 * `withActivityBatch` in het log komt (via recordChanges en recordEvent in ./activity), krijgt hetzelfde `batch_id`.
 * Zo is een bulkactie ook na herladen en via de API in één stap terug te draaien (revertActivityBatch).
 *
 * Automatiseringen die op een wijziging reageren, vallen er bewust buiten (`outsideActivityBatch`): net als Ongedaan
 * maken in de browser draait "Alles terugdraaien" alleen terug wat de bulkactie zelf deed.
 */

const store = new AsyncLocalStorage<string>();

/** Het kenmerk van de batch die nu loopt, of null. */
export const currentActivityBatch = (): string | null => store.getStore() ?? null;

/**
 * `fn` als één batch uitvoeren. Zonder `batchId` maakt de server er een. Loopt er al een batch (een bulkactie die een
 * andere aanroept), dan hoort alles bij die batch.
 */
export function withActivityBatch<T>(fn: (batchId: string) => Promise<T>, batchId?: string | null): Promise<T> {
  const open = store.getStore();
  if (open) return fn(open);
  const id = batchId ?? randomUUID();
  return store.run(id, () => fn(id));
}

/** Buiten de lopende batch (automatiseringen die op een wijziging reageren). */
export function outsideActivityBatch<T>(fn: () => T): T {
  return store.exit(fn);
}

/**
 * Een batch-id uit de browser: zodat meer aanroepen (één per item) samen één batch vormen. Is het kenmerk al van
 * iemand anders, dan weigeren we: je kunt je wijzigingen niet in de batch van een ander laten vallen.
 */
export async function checkOwnBatch(user: Pick<CurrentUser, "id">, batchId: string) {
  const [other] = await db
    .select({ id: itemActivity.id })
    .from(itemActivity)
    .where(and(eq(itemActivity.batchId, batchId), ne(itemActivity.actorId, user.id)))
    .limit(1);
  if (other) throw new AccessError(t("activiteit.batch.nietVanJou"));
}

/** `fn` in de batch uit de browser (na controle), of gewoon uitvoeren zonder batch-id. */
export async function inClientBatch<T>(user: Pick<CurrentUser, "id">, batchId: string | null | undefined, fn: () => Promise<T>): Promise<T> {
  if (!batchId) return fn();
  await checkOwnBatch(user, batchId);
  return withActivityBatch(() => fn(), batchId);
}
