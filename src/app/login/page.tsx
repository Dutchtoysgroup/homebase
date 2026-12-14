import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, devLoginEnabled, entraEnabled, ssoEnabled } from "@/auth";
import { Suspense } from "react";
import { loginDev } from "@/app/actions";
import { db } from "@/db";
import { and, eq, isNull } from "drizzle-orm";
import { users } from "@/db/schema";
import { HomebaseMark } from "@/components/Logo";
import { safeNext } from "@/lib/sso";
import { SubmitButton } from "@/components/SubmitButton";
import { desktopVersion, supportsBrowserLogin } from "@/lib/desktop-login";
import { BrowserLogin } from "./BrowserLogin";
import { MicrosoftLogin } from "@/components/MicrosoftLogin";
import { OudeLoginMelding } from "@/components/OudeLoginMelding";
import { oudeLoginActief, oudeLoginDatum, oudeRouteOpen } from "@/lib/oude-login";
import { t } from "@/lib/teksten";

export const metadata = { title: "Inloggen" };

const errors: Record<string, string> = {
  uitgezet: "Je account staat uit. Vraag een beheerder om het weer aan te zetten.",
  AccessDenied: "Inloggen is niet gelukt. Gebruik je EXIT-account, of vraag een beheerder om hulp.",
  sso: "Inloggen is niet gelukt. Probeer het opnieuw; lukt het dan nog niet, vraag een beheerder om hulp.",
  "sso-uit": "Inloggen via het dashboard is nog niet ingesteld. Zie docs/azure-setup.md.",
  desktop: "Inloggen in de app is niet gelukt. Probeer het opnieuw.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ fout?: string; error?: string; next?: string }> }) {
  const session = await auth();
  const params = await searchParams;
  const next = safeNext(params.next);
  if (session?.user?.id && !params.fout) redirect(next ?? "/");
  const error = errors[params.fout ?? params.error ?? ""] ?? (params.error ? "Inloggen is niet gelukt. Probeer het opnieuw." : null);
  const testUsers = devLoginEnabled
    ? await db
        .select({ email: users.email, name: users.name })
        .from(users)
        .where(and(isNull(users.entraOid), isNull(users.marketingId), eq(users.isTest, false)))
    : [];
  // De desktop-app (1.5.0 en nieuwer) logt in via de gewone browser; zie src/lib/desktop-login.ts.
  const appLogin = supportsBrowserLogin(desktopVersion((await headers()).get("user-agent")));
  // Melding over de oude inlogroute (regel 6), zolang die er nog is.
  const oudeLogin = ssoEnabled && oudeLoginActief() ? oudeLoginDatum() : null;

  const oudeRoute = ssoEnabled && oudeRouteOpen(entraEnabled);

  const gewoon = (
    <>
      {/* Overstap december 2026: Microsoft voorop, de oude route (dashboard-account) eronder tot OUDE_LOGIN_TOT. */}
      {entraEnabled && <MicrosoftLogin next={next} style={{ width: "100%" }} />}
      {oudeRoute && entraEnabled && <div className="divider">of</div>}
      {oudeRoute && (
        <a className={entraEnabled ? "btn" : "btn primary"} href={next ? `/auth/login?next=${encodeURIComponent(next)}` : "/auth/login"} style={{ width: "100%" }}>
          Inloggen met je dashboard-account
        </a>
      )}
      {!ssoEnabled && !entraEnabled && !devLoginEnabled && (
        <div className="banner admin">Inloggen is nog niet ingesteld. Zie docs/azure-setup.md.</div>
      )}
      {devLoginEnabled && (entraEnabled || ssoEnabled) && <div className="divider">of</div>}
      {devLoginEnabled && (
        <form action={loginDev} className="row">
          {next && <input type="hidden" name="next" value={next} />}
          <select name="email" id="dev-email" aria-label="Testgebruiker" style={{ flex: 1 }}>
            {testUsers.map((u) => (
              <option key={u.email} value={u.email}>{u.name}</option>
            ))}
          </select>
          <SubmitButton className="btn">Testlogin</SubmitButton>
        </form>
      )}
      {devLoginEnabled && <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Testlogin staat aan: alleen voor lokaal ontwikkelen.</p>}
    </>
  );

  return (
    <main className="center">
      <div className="auth-card">
        <div className="login-brand">
          <HomebaseMark size={72} animated />
          <div>
            <h1>Homebase</h1>
            <div className="muted">van EXIT Toys</div>
          </div>
        </div>
        <p className="muted" style={{ margin: "4px 0 0" }}>
          Plannen, notuleren en ideeën uitwerken. {entraEnabled ? "Log in met je Microsoft-account van EXIT." : "Log in met je account van het EXIT-dashboard."}
        </p>
        {error && <div className="banner error" role="alert">{error}</div>}
        {oudeLogin && (
          <Suspense fallback={null}>
            <OudeLoginMelding dag={oudeLogin.dag} datum={oudeLogin.datum} knop={false} vast />
          </Suspense>
        )}
        {appLogin ? <BrowserLogin microsoft={entraEnabled ? t("login.microsoft") : null}>{gewoon}</BrowserLogin> : gewoon}
        <div className="payoff">GO PLAY!</div>
      </div>
    </main>
  );
}
