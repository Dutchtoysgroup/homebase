import "../globals.css";
import type { Viewport } from "next";
import { cookies } from "next/headers";
import { Suspense, type CSSProperties } from "react";
import { CommandPalette } from "@/components/CommandPalette";
import { AvatarProvider } from "@/components/Avatar";
import { avatarVersions } from "@/lib/avatars";
import { Sidebar } from "@/components/Sidebar";
import { SidebarResizer } from "@/components/SidebarResizer";
import { DesktopUpdate } from "@/components/DesktopUpdate";
import { UpgradeBanner } from "@/components/UpgradeBanner";
import { KeepDesktopZoom } from "@/components/DesktopZoom";
import { Toaster } from "@/components/Toast";
import { UndoLayer } from "@/components/UndoLayer";
import { ToetsenLaag } from "@/components/Toetsen";
import { DesktopCommandos } from "@/components/DesktopCommandos";
import { ConnectionBar } from "@/components/ConnectionBar";
import { FocusEngine } from "@/components/focus/FocusEngine";
import { idleFocus } from "@/lib/focus";
import { ItemPanelHost } from "@/components/ItemPanel";
import { getSidebar, getUserCached } from "@/lib/access";
import { knownTargets } from "@/lib/palette-local";
import { t } from "@/lib/teksten";
import { requireRealUser, requireUser } from "@/lib/session";
import { entraEnabled } from "@/auth";
import { isOudeRoute, oudeLoginActief, oudeLoginDatum } from "@/lib/oude-login";
import { OudeLoginMelding } from "@/components/OudeLoginMelding";
import { BekijkAlsBalk } from "@/components/BekijkAlsBalk";
import { parseUpdateReminder } from "@/lib/settings";
import { ThemeSync } from "@/components/ThemeSync";
import { parseColorScheme, parseTheme } from "@/lib/theme";
import { Tour } from "@/components/Tour";
import { SIDEBAR_COOKIE, clampSidebarWidth } from "@/lib/sidebar-width";
import { labsTestVoor, labsVoor } from "@/lib/labs";
import { Onderbalk } from "@/components/Onderbalk";
import { unreadCountCached } from "@/lib/notifications";
import { LABS_GEZIEN_COOKIE, LABS_INBOX_GEZIEN_COOKIE, leesLabsGezien, type LabFlag } from "@/lib/labs-model";
import { LabsProvider } from "@/components/Labs";

async function InitialFocus() {
  const user = await requireUser();
  return <FocusEngine initial={await idleFocus(user).catch(() => null)} />;
}

/** Met de onderbalk loopt de pagina door tot de onderrand; de balk houdt zelf ruimte voor de streep van de iPhone. */
export async function generateViewport(): Promise<Viewport> {
  const labs = await labsVoor(await requireUser()).catch(() => null);
  return labs?.has("mobiel-duim") ? { viewportFit: "cover" } : {};
}

export default async function WerkplekLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const real = await requireRealUser(); // gecachet: dezelfde query als in requireUser
  // Melding over de oude inlogroute (regel 6), niet voor wie al met Microsoft is ingelogd.
  const oudeLogin = isOudeRoute(real.loginVia) && oudeLoginActief() ? oudeLoginDatum() : null;
  // Hergebruikt de gecachte gebruikersregel uit requireUser: scheelt twee extra queries per paginaweergave.
  // Profielfoto's zijn versiering: lukt het ophalen niet, dan staan er initialen.
  // Homebase Labs: van de bekeken gebruiker (bij "Bekijk als" de testgebruiker). Lukt lezen niet, dan staat alles uit.
  // De zijbalk (React cache: dezelfde gegevens als in <Sidebar>, geen extra query) geeft Ctrl+K wat hij meteen kan tonen.
  const [fullUser, avatars, labs, tester, sidebar, jar] = await Promise.all([
    getUserCached(user.id),
    avatarVersions().catch(() => ({})),
    labsVoor(user).catch(() => new Set<LabFlag>()),
    labsTestVoor(user).catch((): LabFlag[] => []),
    getSidebar(user).catch(() => null),
    cookies(),
  ]);
  const updateReminder = parseUpdateReminder(fullUser?.updateReminder);
  const seenTour = Boolean(fullUser?.tourDoneAt);
  const sidebarWidth = clampSidebarWidth(jar.get(SIDEBAR_COOKIE)?.value);
  // Het uiterlijk van wie er echt achter het scherm zit, ook bij "Bekijk als".
  const realUser = real.id === user.id ? fullUser : await getUserCached(real.id);
  return (
    <LabsProvider flags={[...labs]} tester={tester} gezien={leesLabsGezien(jar.get(LABS_GEZIEN_COOKIE)?.value, jar.has(LABS_INBOX_GEZIEN_COOKIE))}>
    <AvatarProvider versions={avatars}>
    {/* Eerst in de tabvolgorde: over de zijbalk heen naar de inhoud. Alleen zichtbaar als hij focus heeft. */}
    <a href="#inhoud" className="skip-link">{t("werkplek.naarInhoud")}</a>
    <ThemeSync theme={parseTheme(realUser?.theme)} colorScheme={parseColorScheme(realUser?.colorScheme)} />
    <div className="shell" style={{ "--sidebar-w": `${sidebarWidth}px` } as CSSProperties}>
      <CommandPalette known={sidebar ? knownTargets(sidebar) : []} beheerder={user.isAdmin} />
      <Toaster />
      <UndoLayer />
      <ToetsenLaag />
      <DesktopCommandos />
      <ConnectionBar />
      <Suspense fallback={null}><InitialFocus /></Suspense>
      <Sidebar user={user} />
      <SidebarResizer initial={sidebarWidth} />
      <main className="main" id="inhoud" tabIndex={-1}>
        {user.viewedBy && <BekijkAlsBalk naam={user.name} />}
        {oudeLogin && !user.viewedBy && (
          <Suspense fallback={null}>
            <OudeLoginMelding dag={oudeLogin.dag} datum={oudeLogin.datum} knop={entraEnabled} />
          </Suspense>
        )}
        <DesktopUpdate reminder={updateReminder} />
        <UpgradeBanner />
        <KeepDesktopZoom />
        {children}
      </main>
      {labs.has("mobiel-duim") && <Onderbalk initialUnread={await unreadCountCached(user).catch(() => 0)} />}
      {!seenTour && <Tour start />}
      <Suspense fallback={null}>
        <ItemPanelHost />
      </Suspense>
    </div>
    </AvatarProvider>
    </LabsProvider>
  );
}
