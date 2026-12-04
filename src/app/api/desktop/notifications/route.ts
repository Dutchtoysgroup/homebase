import { z } from "zod";
import { json } from "@/lib/api/http";
import { desktopUser } from "@/lib/desktop-session";
import { listNotifications, markRead, unreadCount } from "@/lib/notifications";
import { notificationHref, notificationLine, notificationText } from "@/lib/notification-text";
import { getNotificationPush } from "@/lib/notification-mail";
import { wantsPush } from "@/lib/notification-mail-model";

export const dynamic = "force-dynamic";

/**
 * Meldingen voor de desktop-apps: systeemmeldingen, de teller op het Dock-icoon of de taakbalk en het lijstje in de
 * menubalk (desktop/src/meldingen.ts). De app vraagt dit elke 45 seconden op met de inlogcookie van het venster.
 */
export async function GET(req: Request) {
  const user = await desktopUser(req);
  if (!user) return json({ error: "Niet ingelogd." }, 401);
  const [items, unread, prefs] = await Promise.all([listNotifications(user, 20), unreadCount(user), getNotificationPush(user)]);
  return json({
    userId: user.id,
    unread,
    items: items.map((n) => ({
      id: n.id,
      read: n.read,
      createdAt: n.createdAt,
      ...notificationText(n),
      line: notificationLine(n),
      href: notificationHref(n),
      // Deze soort niet als systeemmelding (4.5); wel in het lijstje en de teller. Oudere apps negeren dit.
      silent: !wantsPush(prefs, n.kind),
    })),
  });
}

const body = z.object({ ids: z.array(z.uuid()).max(100).optional() });

/** Gelezen markeren vanuit de app (klik op een systeemmelding, of "Alles gelezen" in de menubalk). */
export async function POST(req: Request) {
  const user = await desktopUser(req);
  if (!user) return json({ error: "Niet ingelogd." }, 401);
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: "Ongeldige invoer." }, 400);
  await markRead(user, parsed.data.ids);
  return json({ unread: await unreadCount(user) });
}
