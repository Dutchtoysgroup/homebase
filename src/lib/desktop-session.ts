import "server-only";
import { auth } from "@/auth";
import { getUser, type CurrentUser } from "./access";

/**
 * De ingelogde gebruiker voor de adressen die de desktop-app zelf aanroept (/api/desktop/…), met de inlogcookie van
 * het venster. Geen redirect zoals requireUser: de app wil een 401 zien. Verzoeken die vanaf een andere website komen
 * (Origin klopt niet) weigeren we, zodat een andere site niet namens jou iets kan doen.
 */
export async function desktopUser(req: Request): Promise<CurrentUser | null> {
  const origin = req.headers.get("origin");
  if (origin && origin !== "null" && new URL(origin).host !== new URL(req.url).host) return null;
  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : undefined;
  if (!user?.active || !user.privacyAcceptedAt) return null;
  return { id: user.id, isAdmin: user.isAdmin, active: user.active, name: user.name, email: user.email };
}
