import { z } from "zod";
import { notificationHref, notificationText } from "./notification-text";
import type { NotificationItem } from "./notifications";

/**
 * Pushmeldingen (R23), het pure deel: welk abonnement we aannemen, hoe een apparaat heet en wat er in de melding
 * staat. De server stuurt alleen naar de pushdiensten van de browsers zelf; elk ander adres weigeren we, zodat
 * niemand Homebase naar een willekeurige server kan laten posten.
 */

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];

export function isPushEndpoint(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  return PUSH_HOSTS.some((re) => re.test(u.hostname.toLowerCase()));
}

const b64url = z.string().min(8).max(200).regex(/^[A-Za-z0-9_-]+=*$/);

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().max(1000).refine(isPushEndpoint, "Dit is geen adres van een pushdienst."),
  keys: z.object({ p256dh: b64url, auth: b64url }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

/** Een korte naam voor het apparaat, uit de user-agent. Alleen om het in de lijst te herkennen. */
export function deviceLabel(ua: string | null | undefined): string {
  const s = ua ?? "";
  const os = /iPhone/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? "Android" : /Mac OS X|Macintosh/.test(s) ? "Mac" : /Windows/.test(s) ? "Windows" : /Linux/.test(s) ? "Linux" : "";
  const browser = /Edg\//.test(s) ? "Edge" : /Firefox\//.test(s) ? "Firefox" : /Chrome\//.test(s) || /CriOS/.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "";
  if (os === "iPhone" || os === "iPad") return os;
  if (os && browser) return `${browser} op ${os}`;
  return os || browser || "Onbekend apparaat";
}

export interface PushPayload {
  title: string;
  body: string;
  /** Pad binnen Homebase, of "/" als er niets te openen is. */
  url: string;
  /** Meldingen met dezelfde tag vervangen elkaar op het apparaat. */
  tag: string;
}

export function pushPayload(n: NotificationItem): PushPayload {
  const { title, body } = notificationText(n);
  const href = notificationHref(n);
  return { title, body: body.length > 180 ? `${body.slice(0, 177)}…` : body, url: href ?? "/", tag: n.id };
}

/** Een telefoon (geen tablet of computer): daar opent een pushmelding de kaart van "Even afhandelen" (Labs). */
export const isTelefoon = (device: string) => /iPhone|Android/.test(device);

export const kaartUrl = (n: Pick<NotificationItem, "id">) => `/afhandelen?kaart=${n.id}`;
