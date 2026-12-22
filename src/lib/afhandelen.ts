import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import type { CurrentUser } from "./access";
import { bouwKaarten, vooraan, type Kaart } from "./afhandelen-model";
import { localParts } from "./automation-model";
import { myTasks } from "./databases";
import { haalInbox, regelVoor } from "./inbox-nul";
import { listNotifications } from "./notifications";
import { notificationHref } from "./notification-text";

export interface Stapel {
  kaarten: Kaart[];
  /** Er wacht nog meer in de Inbox dan in één keer past. */
  meer: boolean;
}

/** De stapel van "Even afhandelen": je Inbox (Te doen) en wat te laat is, met je eigen rechten opgehaald. */
export async function haalStapel(user: CurrentUser, nu = new Date()): Promise<Stapel> {
  const [inbox, taken] = await Promise.all([haalInbox(user, { weergave: "todo" }, nu), myTasks(user)]);
  const l = localParts(nu);
  return { kaarten: bouwKaarten(inbox.regels, taken, `${l.day}T${l.time}`), meer: inbox.meer };
}

/**
 * Vanaf een pushmelding: de stapel met die kaart vooraan. Is de melding al afgehandeld (op een ander apparaat), dan
 * `naar`: waar de melding over ging. Bestaat hij niet of is hij niet van jou, dan gewoon de stapel.
 */
export async function haalStapelVoor(user: CurrentUser, meldingId: string, nu = new Date()): Promise<Stapel & { naar?: string }> {
  const stapel = await haalStapel(user, nu);
  const [n] = await db.select({ id: notifications.id, pageId: notifications.pageId, readAt: notifications.readAt }).from(notifications)
    .where(and(eq(notifications.id, meldingId), eq(notifications.userId, user.id)));
  if (!n) return stapel;
  if (n.readAt) {
    const [melding] = await listNotifications(user, 1, { ids: [n.id] });
    const naar = melding ? notificationHref(melding) : null;
    return naar ? { ...stapel, naar } : stapel;
  }
  const key = n.pageId ?? `n:${n.id}`;
  if (stapel.kaarten.some((k) => k.regel?.key === key)) return { ...stapel, kaarten: vooraan(stapel.kaarten, key) };
  // Past net niet in de eerste bladzijde van de Inbox: apart ophalen.
  const regel = await regelVoor(user, "todo", key);
  return regel ? { ...stapel, kaarten: [{ key: `m:${key}`, regel, taak: null }, ...stapel.kaarten] } : stapel;
}
