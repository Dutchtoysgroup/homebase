import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getUserCached, type CurrentUser } from "./access";
import { logViewAsAction, viewTarget } from "./test-users";

/** De ingelogde gebruiker, of de testgebruiker als wie een beheerder kijkt (`viewedBy` is dan de beheerder). */
export type SessionUser = CurrentUser & { viewedBy?: { id: string; name: string } };

/**
 * De echte ingelogde gebruiker, zonder "Bekijk als": voor het wisselen zelf en voor wat altijd van jezelf is.
 * Stuurt naar /login als er niemand is ingelogd of het account is uitgezet.
 */
export const requireRealUser = cache(async (): Promise<CurrentUser & { viewingAsId: string | null; privacyAcceptedAt: Date | null; loginVia: string | null }> => {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) redirect("/login");
  const user = await getUserCached(id);
  if (!user || !user.active) redirect("/login?fout=uitgezet");
  return {
    id: user.id,
    isAdmin: user.isAdmin,
    active: user.active,
    name: user.name,
    email: user.email,
    viewingAsId: user.viewingAsId,
    privacyAcceptedAt: user.privacyAcceptedAt,
    loginVia: session?.loginVia ?? null,
  };
});

/**
 * De ingelogde gebruiker, vers uit de database (zodat uitzetten of beheerdersrechten direct gelden).
 * Stuurt naar /login als er niemand is ingelogd of het account is uitgezet,
 * en naar /privacy als de privacymelding nog niet is gezien (B5).
 *
 * Kijkt een beheerder als een testgebruiker (src/lib/test-users.ts), dan krijg je die testgebruiker terug, met
 * precies diens rechten. Een serveractie in die tijd komt in het beheerlog op naam van de beheerder.
 */
export const requireUser = cache(async (opts: { allowWithoutPrivacy?: boolean } = {}): Promise<SessionUser> => {
  const real = await requireRealUser();
  if (!real.privacyAcceptedAt && !opts.allowWithoutPrivacy) redirect("/privacy");
  // R4: "was vandaag actief" (eens per dag per proces; wacht er niet op). Altijd de echte gebruiker.
  void import("./usage").then((u) => u.recordActive(real.id, "app"));
  const base: CurrentUser = { id: real.id, isAdmin: real.isAdmin, active: real.active, name: real.name, email: real.email };
  if (!real.viewingAsId) return base;

  const target = viewTarget(real, await getUserCached(real.viewingAsId));
  if (!target) return base;
  // Next.js zet deze header bij elke serveractie: dat zijn de schrijfacties vanuit de app.
  const actionId = (await headers()).get("next-action");
  if (actionId) await logViewAsAction(real, target.id, actionId);
  return {
    id: target.id,
    isAdmin: target.isAdmin,
    active: target.active,
    name: target.name,
    email: target.email,
    viewedBy: { id: real.id, name: real.name },
  };
});

/**
 * Hetzelfde als requireUser, maar voor route handlers (uploads, export, live, uren, import): geen redirect maar null
 * (de route geeft dan zelf een 401). Zo werkt "Bekijk als" ook daar, en komt een POST/PUT/DELETE in die tijd in het
 * beheerlog op naam van de beheerder.
 */
export async function routeUser(req: Request): Promise<SessionUser | null> {
  const session = await auth();
  const id = session?.user?.id;
  const real = id ? await getUserCached(id) : undefined;
  if (!real?.active) return null;
  const base: CurrentUser = { id: real.id, isAdmin: real.isAdmin, active: real.active, name: real.name, email: real.email };
  const target = real.viewingAsId ? viewTarget(real, await getUserCached(real.viewingAsId)) : null;
  if (!target) return base;
  if (req.method !== "GET" && req.method !== "HEAD") await logViewAsAction(real, target.id, `${req.method} ${new URL(req.url).pathname}`);
  return { id: target.id, isAdmin: target.isAdmin, active: target.active, name: target.name, email: target.email, viewedBy: { id: real.id, name: real.name } };
}
