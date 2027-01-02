import NextAuth, { type NextAuthRequest } from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { lichteLogin } from "@/lib/licht-login";
import { sessionConfig } from "@/lib/session-config";

/**
 * Houdt de inlogsessie levend zolang je Homebase gebruikt.
 *
 * NextAuth verlengt de sessiecookie alleen als hij die mag terugschrijven. auth() in een servercomponent mag dat niet
 * (Next.js staat daar geen cookies toe), dus zonder deze proxy verliep de cookie een vaste tijd na het inloggen, hoe
 * actief je ook was. Hier lezen we de cookie bij elk paginabezoek en zetten we een verse terug met een nieuwe
 * verlooptijd (zie src/lib/session-config.ts).
 *
 * Bewust een eigen, lichte NextAuth-instantie: zonder providers en zonder database, zodat de proxy geen tweede
 * verbindingspool opent. Hetzelfde AUTH_SECRET en dezelfde sessie-instellingen als src/auth.ts, dus dezelfde cookie.
 * Alleen GET: in- en uitloggen gaan via POST (serveracties) of via de uitgesloten paden hieronder, en die zetten
 * zelf een cookie die wij niet mogen overschrijven met de oude sessie.
 */
const { auth } = NextAuth({
  providers: [],
  session: sessionConfig,
  trustHost: true,
  callbacks: { jwt: ({ token }) => token },
});

const verlengen = auth((_req: NextAuthRequest, _ev: NextFetchEvent) => undefined);

/** De sessiecookie, ook in stukken (.0, .1, …) en met het voorvoegsel dat NextAuth op https gebruikt. */
const SESSIECOOKIE = /^(__Secure-)?authjs\.session-token(\.\d+)?$/;

export default async function proxy(req: NextRequest, ev: NextFetchEvent) {
  if (req.method !== "GET") return;
  if (!req.cookies.getAll().some((c) => SESSIECOOKIE.test(c.name))) {
    // Niet ingelogd: niets te verlengen. De inlogpagina is dan een vast document zonder React (src/app/login/licht).
    return lichteLogin(req.nextUrl, req.headers) ? NextResponse.rewrite(new URL("/login/licht", req.url)) : undefined;
  }
  const res = await verlengen(req, ev);
  // Alleen de sessiecookie doorgeven; NextAuth zet hier ook csrf- en callback-cookies die we niet nodig hebben.
  const uit = NextResponse.next();
  for (const c of res?.headers.getSetCookie() ?? []) {
    if (SESSIECOOKIE.test(c.slice(0, c.indexOf("=")))) uit.headers.append("set-cookie", c);
  }
  return uit;
}

export const config = {
  matcher: [
    // Niet voor bestanden en niet voor de paden waar in- of uitgelogd wordt (die zetten zelf de cookie). Ook niet voor
    // uploads (api/files, api/import): Next.js buffert de body voor de proxy tot 10 MB, en een grotere upload kwam
    // daardoor kapot aan (een bijlage van 12 MB gaf een serverfout, terwijl 25 MB mag).
    "/((?!_next/static|_next/image|icon.svg|favicon.ico|sw.js|manifest.webmanifest|icons/|blood/icon-|fonts/|apple-icon|api/auth|api/files|api/import|auth/|desktop/login|agenda/|api/v1|api/mcp|mcp|oauth).*)",
  ],
};
