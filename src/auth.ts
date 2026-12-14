import NextAuth, { type NextAuthConfig } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import Credentials from "next-auth/providers/credentials";
import { cookies } from "next/headers";
import { eq, lt } from "drizzle-orm";
import { db } from "@/db";
import { ssoTickets, users } from "@/db/schema";
import { upsertUserFromLogin } from "@/lib/access";
import { controleer, OngeldigTicket, ssoConfig, STATE_COOKIE } from "@/lib/sso";
import { DesktopLoginError, redeemDesktopCode } from "@/lib/desktop-login";
import { sessionConfig } from "@/lib/session-config";
import { oudeRouteOpen, sessieTelt } from "@/lib/oude-login";

/**
 * Testlogin zonder Microsoft. Alleen lokaal: staat uit tenzij AUTH_DEV_LOGIN=true,
 * en werkt nooit op Azure App Service (daar is WEBSITE_SITE_NAME altijd gezet).
 */
// Testlogin alleen lokaal: nooit op Azure App Service en nooit in een productiebuild, ook niet als AUTH_DEV_LOGIN per ongeluk aan staat.
export const devLoginEnabled =
  process.env.AUTH_DEV_LOGIN === "true" && !process.env.WEBSITE_SITE_NAME && process.env.NODE_ENV !== "production";
export const entraEnabled = Boolean(process.env.AUTH_MICROSOFT_ENTRA_ID_ID && process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER);
/** Aanmelden via admin.dashboard-exit.com met het Marketing-account (zie src/lib/sso.ts). */
export const ssoEnabled = ssoConfig() !== null;

const adminEmails = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

/** Beheerder volgens ADMIN_EMAILS; undefined als die leeg is (dan blijft de waarde in de database staan). */
function isAdminFromEmail(email: string): boolean | undefined {
  return adminEmails.length ? adminEmails.includes(email.toLowerCase()) : undefined;
}

declare module "next-auth" {
  interface Session {
    /** Hoe deze sessie is ingelogd: "microsoft-entra-id", "sso", "dev", of leeg bij een sessie van vóór 1.49.0. */
    loginVia?: string;
  }
}

/** Entra-claims: object-id en e-mail (preferred_username als er geen email-claim is). */
function entraIdentity(profile: Record<string, unknown> | undefined) {
  const oid = (profile?.oid as string | undefined) ?? (profile?.sub as string | undefined);
  const email = (profile?.email as string | undefined) ?? (profile?.preferred_username as string | undefined);
  return { oid, email: email?.trim().toLowerCase() };
}

const providers: NextAuthConfig["providers"] = [];
// Inloggen met Microsoft (overstap december 2026, zie docs/entra-login.md). "Toewijzing vereist" staat aan in Entra:
// wie hier binnenkomt zit in de groep Homebase-Access, dus de app controleert de groep niet zelf. Beheerder word je
// alleen via ADMIN_EMAILS; een nieuw account is een gewone gebruiker.
if (entraEnabled) {
  providers.push(
    MicrosoftEntraID({
      clientId: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
      clientSecret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
      issuer: process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
    }),
  );
}
if (ssoEnabled) {
  providers.push(
    Credentials({
      id: "sso",
      name: "Marketing-account",
      credentials: { ticket: { label: "Ticket" } },
      // Draait in het verzoek van /auth/callback: de state-cookie van deze browser is hier te lezen.
      async authorize(credentials) {
        const cfg = ssoConfig();
        if (!cfg || !oudeRouteOpen(entraEnabled)) return null;
        const state = (await cookies()).get(STATE_COOKIE)?.value;
        let t;
        try {
          t = controleer(cfg.geheim, String(credentials?.ticket ?? ""), state);
        } catch (e) {
          if (e instanceof OngeldigTicket) {
            console.warn(`SSO-ticket geweigerd: ${e.message}`);
            return null;
          }
          throw e;
        }
        // Elk ticket maar één keer (tegen hergebruik uit de browsergeschiedenis of een log).
        await db.delete(ssoTickets).where(lt(ssoTickets.expiresAt, new Date()));
        const nieuw = await db
          .insert(ssoTickets)
          .values({ jti: t.jti, expiresAt: new Date(t.verloopt * 1000) })
          .onConflictDoNothing()
          .returning({ jti: ssoTickets.jti });
        if (!nieuw.length) {
          console.warn("SSO-ticket geweigerd: al gebruikt");
          return null;
        }
        const user = await upsertUserFromLogin({
          onboarding: true,
          entraOid: null,
          marketingId: t.marketingId,
          email: t.email,
          name: t.naam,
          isAdmin: isAdminFromEmail(t.email),
        });
        if (!user.active) return null;
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  );
}
// De desktop-app logt in via de gewone browser en wisselt daarna een eenmalige code in (src/lib/desktop-login.ts).
// Alleen aan te roepen vanuit /desktop/login/inwisselen, in het venster van de app; zonder de verifier van de app
// is een code niets waard.
providers.push(
  Credentials({
    id: "desktop",
    name: "Homebase-app",
    credentials: { code: { label: "Code" }, verifier: { label: "Verifier" } },
    async authorize(credentials) {
      try {
        const user = await redeemDesktopCode(String(credentials?.code ?? ""), String(credentials?.verifier ?? ""));
        return { id: user.id, email: user.email, name: user.name, loginVia: user.loginVia };
      } catch (e) {
        if (e instanceof DesktopLoginError) {
          console.warn(`Inloggen in de app geweigerd: ${e.message}`);
          return null;
        }
        throw e;
      }
    },
  }),
);
if (devLoginEnabled) {
  providers.push(
    Credentials({
      id: "dev",
      name: "Testgebruiker",
      credentials: { email: { label: "E-mail" } },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").toLowerCase();
        const user = await db.query.users.findFirst({ where: eq(users.email, email) });
        if (!user || user.entraOid || user.marketingId || user.isTest) return null; // alleen geseede testgebruikers, niet die van Bekijk als
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  // Glijdende termijn: src/proxy.ts verlengt de cookie bij elk paginabezoek.
  session: sessionConfig,
  pages: { signIn: "/login", error: "/login" },
  trustHost: true,
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "microsoft-entra-id") return true;
      const { oid, email } = entraIdentity(profile);
      if (!oid || !email) return false;
      // Koppelt aan een bestaand account op entra_oid, anders op e-mail (met aliassen), en slaat het entra_oid op.
      const user = await upsertUserFromLogin({
        onboarding: true,
        entraOid: oid,
        email,
        name: (profile?.name as string | undefined) ?? email,
        isAdmin: isAdminFromEmail(email),
      });
      return user.active;
    },
    async jwt({ token, account, profile, user }) {
      if (account?.provider === "microsoft-entra-id") {
        const { oid } = entraIdentity(profile);
        const row = oid ? await db.query.users.findFirst({ where: eq(users.entraOid, oid) }) : undefined;
        if (row) token.uid = row.id;
        token.loginVia = "microsoft-entra-id";
      } else if (account?.provider === "sso" && user?.id) {
        token.uid = user.id; // het account is in authorize al aangemaakt of bijgewerkt
        token.loginVia = "sso";
      } else if (account?.provider === "desktop" && user?.id) {
        token.uid = user.id;
        // De app neemt de route van de browser over (src/lib/desktop-login.ts).
        token.loginVia = (user as { loginVia?: string | null }).loginVia ?? undefined;
      } else if (account?.provider === "dev" && user?.id) {
        await upsertUserFromLogin({ entraOid: null, email: user.email!, name: user.name ?? user.email!, onboarding: true });
        token.uid = user.id;
        token.loginVia = "dev";
      }
      return token;
    },
    async session({ session, token }) {
      // Sessies van de oude route tellen vanaf OUDE_LOGIN_TOT niet meer: zonder id is er nergens iemand ingelogd.
      if (!sessieTelt(typeof token.loginVia === "string" ? token.loginVia : null, entraEnabled)) return session;
      if (token.uid) session.user.id = token.uid as string;
      if (typeof token.loginVia === "string") session.loginVia = token.loginVia;
      return session;
    },
  },
});
