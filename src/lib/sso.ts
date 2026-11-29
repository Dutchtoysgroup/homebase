import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Aanmelden via het platformdashboard (admin.dashboard-exit.com), net als het contractregister en Zipchat.
 *
 * Homebase heeft geen eigen wachtwoorden. /auth/login zet een willekeurige state in een cookie en stuurt de
 * browser naar `<admin>/sso/homebase/start?state=…`. Admin laat je aanmelden via het Marketing-dashboard
 * (wachtwoord + 2FA, of een passkey) en stuurt je terug naar /auth/callback?ticket=…. Wie erin mag, beslist
 * Homebase zelf: elk Marketing-account, zolang het in Homebase niet is uitgezet.
 *
 * Ticket: base64url(JSON) + "." + base64url(HMAC-SHA256(geheim, body)), met iss "admin" en aud "homebase",
 * twee minuten geldig. De uitgever staat in dtg-data-platform, dashboard/src/lib/sso-uitgifte.ts
 * (app `homebase`, SSO_HOMEBASE_SECRET en SSO_HOMEBASE_URL daar; hier ADMIN_SSO_SECRET).
 * Hier: handtekening, uitgever, audience, verlooptijd en state. De jti (tegen hergebruik) controleert de
 * aanroeper in de database (tabel sso_tickets).
 */

export const AUDIENCE = "homebase";
export const ISSUER = "admin";
export const STATE_COOKIE = "hb_sso_state";
export const NEXT_COOKIE = "hb_sso_next";

/** Alleen een pad binnen Homebase als terugkeeradres na het inloggen (geen //host of https://…). */
export function safeNext(next: string | null | undefined): string | null {
  return typeof next === "string" && /^\/(?!\/)[^\s\\]*$/.test(next) && next.length < 2000 ? next : null;
}

export class OngeldigTicket extends Error {}

export type Ticket = {
  jti: string;
  marketingId: string;
  email: string;
  naam: string;
  rol: string;
  verloopt: number;
};

/** Adres van admin en het gedeelde geheim, of null als SSO niet is ingesteld. */
export function ssoConfig(): { adminUrl: string; geheim: string } | null {
  const geheim = process.env.ADMIN_SSO_SECRET ?? "";
  const adminUrl = (process.env.ADMIN_SSO_URL ?? "https://admin.dashboard-exit.com").replace(/\/+$/, "");
  const lokaal = process.env.NODE_ENV !== "production" && /^http:\/\/localhost(:\d+)?$/.test(adminUrl);
  if (geheim.length < 32 || !(adminUrl.startsWith("https://") || lokaal)) return null;
  return { adminUrl, geheim };
}

export function nieuweState(): string {
  return randomBytes(32).toString("base64url");
}

export function geldigeState(state: string | undefined | null): state is string {
  return typeof state === "string" && /^[A-Za-z0-9_-]{22,128}$/.test(state);
}

function handtekening(geheim: string, body: string): string {
  return createHmac("sha256", geheim).update(body).digest("base64url");
}

function gelijk(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Alleen voor tests en lokaal: een ticket zoals admin het maakt. */
export function onderteken(geheim: string, payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${handtekening(geheim, body)}`;
}

export function controleer(geheim: string, ticket: string, state: string | undefined, nu = Date.now() / 1000): Ticket {
  if (!geheim || geheim.length < 32) throw new OngeldigTicket("SSO is niet ingesteld");
  if (!ticket || ticket.length > 4096 || ticket.split(".").length !== 2) {
    throw new OngeldigTicket("ticket heeft niet de juiste vorm");
  }
  const [body = "", sig = ""] = ticket.split(".");
  if (!gelijk(sig, handtekening(geheim, body))) throw new OngeldigTicket("handtekening klopt niet");

  let p: Record<string, unknown>;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw new OngeldigTicket("ticket is geen JSON");
  }
  if (!p || typeof p !== "object") throw new OngeldigTicket("ticket is geen object");
  if (p.v !== 1 || p.aud !== AUDIENCE) throw new OngeldigTicket("ticket is niet voor Homebase");
  // Zonder deze controle zou een ticket van een andere uitgever met hetzelfde geheim ook gelden.
  if (p.iss !== ISSUER) throw new OngeldigTicket("ticket komt niet van het platformdashboard");
  if (typeof p.exp !== "number" || p.exp < nu) throw new OngeldigTicket("ticket is verlopen");
  if (typeof p.iat !== "number" || p.iat > nu + 60) throw new OngeldigTicket("ticket komt uit de toekomst");
  // Zonder deze controle kan iemand een slachtoffer onder zijn eigen account laten inloggen (login-CSRF).
  if (!state || typeof p.state !== "string" || !gelijk(p.state, state)) {
    throw new OngeldigTicket("ticket hoort niet bij deze browser");
  }
  for (const veld of ["jti", "sub", "email", "role"]) {
    if (typeof p[veld] !== "string" || !p[veld]) throw new OngeldigTicket(`veld ${veld} ontbreekt`);
  }
  const email = (p.email as string).trim().toLowerCase();
  return {
    jti: p.jti as string,
    marketingId: (p.sub as string).toLowerCase(),
    email,
    naam: typeof p.name === "string" && p.name.trim() ? p.name.trim() : email,
    rol: p.role as string,
    verloopt: p.exp,
  };
}
