import "server-only";
import { parseNotificationPush, wantsPush } from "./notification-mail-model";
import { and, eq, inArray, sql } from "drizzle-orm";
import webpush from "web-push";
import { db } from "@/db";
import { appSettings, pushSubscriptions, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { listNotifications } from "./notifications";
import { labVoor } from "./labs";
import { deviceLabel, isTelefoon, kaartUrl, pushPayload, pushSubscriptionSchema, type PushPayload } from "./push-model";

/**
 * Pushmeldingen op telefoon en computer (R23). Elke melding in Homebase (het belletje) gaat ook als pushmelding naar
 * de apparaten waarop je dat aanzette. Op een iPhone kan dat alleen als Homebase op het beginscherm staat.
 *
 * De VAPID-sleutels (waarmee pushdiensten weten dat de melding van ons komt) staan in VAPID_PUBLIC_KEY en
 * VAPID_PRIVATE_KEY. Staan die er niet, dan maakt Homebase ze één keer zelf en bewaart ze in de database. Wisselen
 * van sleutels maakt bestaande abonnementen ongeldig; die ruimen we vanzelf op.
 */

interface Keys {
  publicKey: string;
  privateKey: string;
}

let cached: Keys | null = null;

async function vapidKeys(): Promise<Keys> {
  if (cached) return cached;
  const pub = process.env.VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (pub && priv) return (cached = { publicKey: pub, privateKey: priv });
  const read = async () => {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "vapid"));
    const v = row?.value as Partial<Keys> | undefined;
    return v?.publicKey && v.privateKey ? { publicKey: v.publicKey, privateKey: v.privateKey } : null;
  };
  const existing = await read();
  if (existing) return (cached = existing);
  const fresh = webpush.generateVAPIDKeys();
  // Twee servers tegelijk: wie het eerst schrijft wint, de ander leest het terug.
  await db.insert(appSettings).values({ key: "vapid", value: fresh }).onConflictDoNothing();
  return (cached = (await read()) ?? fresh);
}

const subject = () => `mailto:${process.env.VAPID_SUBJECT?.replace(/^mailto:/, "") || "noreply@dashboard-exit.com"}`;

export async function pushPublicKey(): Promise<string> {
  return (await vapidKeys()).publicKey;
}

export interface PushDevice {
  id: string;
  device: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export async function listPushDevices(user: CurrentUser): Promise<PushDevice[]> {
  const rows = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id)).orderBy(pushSubscriptions.createdAt);
  return rows.map((r) => ({ id: r.id, device: r.device, createdAt: r.createdAt.toISOString(), lastUsedAt: r.lastUsedAt?.toISOString() ?? null }));
}

/** Een apparaat aanmelden. Hetzelfde adres van iemand anders (gedeelde computer) gaat over naar wie nu inlogt. */
export async function subscribePush(user: CurrentUser, input: unknown, userAgent?: string | null): Promise<PushDevice> {
  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) throw new AccessError(parsed.error.issues[0]?.message ?? "Ongeldig pushabonnement.");
  const { endpoint, keys } = parsed.data;
  const device = deviceLabel(userAgent);
  const [row] = await db
    .insert(pushSubscriptions)
    .values({ userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, device })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: user.id, p256dh: keys.p256dh, auth: keys.auth, device, createdAt: new Date() } })
    .returning();
  return { id: row.id, device: row.device, createdAt: row.createdAt.toISOString(), lastUsedAt: row.lastUsedAt?.toISOString() ?? null };
}

/** Afmelden op adres (vanuit de browser) of op id (vanuit de lijst of de API). Alleen je eigen apparaten. */
export async function unsubscribePush(user: CurrentUser, by: { endpoint?: string; id?: string }): Promise<number> {
  if (!by.endpoint && !by.id) return 0;
  const rows = await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, user.id), by.id ? eq(pushSubscriptions.id, by.id) : eq(pushSubscriptions.endpoint, by.endpoint!)))
    .returning({ id: pushSubscriptions.id });
  return rows.length;
}

type Sender = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<{ statusCode: number }>;

async function defaultSender(): Promise<Sender> {
  // In tests nooit echt versturen: de adressen zijn verzonnen, en een 404 zou het abonnement opruimen.
  if (process.env.NODE_ENV === "test") return async () => ({ statusCode: 201 });
  const keys = await vapidKeys();
  return (sub, payload) => webpush.sendNotification(sub, payload, { vapidDetails: { subject: subject(), ...keys }, TTL: 60 * 60 * 12, urgency: "normal", timeout: 8000 });
}

/**
 * Stuurt de gegeven meldingen naar de apparaten van hun ontvangers. Vraagt de tekst op met de rechten van de
 * ontvanger (een pagina waar die niet meer bij kan, heet "een pagina waar je niet (meer) bij kunt"). Verlopen
 * abonnementen (404 of 410) worden opgeruimd. Fouten blijven binnen deze functie.
 */
export async function pushNotifications(notes: { id: string; userId: string }[], opts: { send?: Sender } = {}): Promise<{ sent: number; removed: number; failed: number }> {
  const result = { sent: 0, removed: 0, failed: 0 };
  if (!notes.length) return result;
  const userIds = [...new Set(notes.map((n) => n.userId))];
  const subs = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, userIds));
  if (!subs.length) return result;
  const people = await db
    .select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active, prefs: users.notificationPush })
    .from(users)
    .where(inArray(users.id, [...new Set(subs.map((s) => s.userId))]));
  const send = opts.send ?? (await defaultSender());
  for (const person of people) {
    if (!person.active) continue;
    const ids = notes.filter((n) => n.userId === person.id).map((n) => n.id);
    // Per soort uit te zetten (4.5); in de inbox staat de melding wel.
    const prefs = parseNotificationPush(person.prefs);
    const items = (await listNotifications(person, ids.length, { ids })).filter((n) => wantsPush(prefs, n.kind));
    if (!items.length) continue;
    const payloads: PushPayload[] = items.map(pushPayload);
    // Labs (mobiel-duim, MOB-13): op een telefoon opent een tik precies de kaart van deze melding.
    const kaart = (await labVoor(person, "mobiel-duim").catch(() => false)) ? items.map((n, i) => ({ ...payloads[i]!, url: kaartUrl(n) })) : null;
    for (const sub of subs.filter((s) => s.userId === person.id)) {
      for (const p of kaart && isTelefoon(sub.device) ? kaart : payloads) {
        try {
          await send({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(p));
          result.sent++;
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
            result.removed++;
            break;
          }
          result.failed++;
          console.error("Pushmelding mislukt", status ?? (e as Error).message);
        }
      }
    }
    await db
      .update(pushSubscriptions)
      .set({ lastUsedAt: sql`now()` })
      .where(and(eq(pushSubscriptions.userId, person.id)));
  }
  return result;
}

/** Een proefmelding naar je eigen apparaten, vanuit Instellingen. */
export async function sendTestPush(user: CurrentUser, opts: { send?: Sender } = {}): Promise<number> {
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
  if (!subs.length) throw new AccessError("Je hebt pushmeldingen nog op geen enkel apparaat aangezet.");
  const send = opts.send ?? (await defaultSender());
  const payload: PushPayload = { title: "Homebase", body: "Pushmeldingen werken op dit apparaat.", url: "/instellingen#push", tag: "proef" };
  let ok = 0;
  for (const sub of subs) {
    try {
      await send({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload));
      ok++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
    }
  }
  return ok;
}
