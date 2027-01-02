import { oudeLoginTot, oudeRouteOpen } from "./oude-login";

/** Of /login de vaste pagina zonder React mag tonen: alleen voor een browser die niets anders nodig heeft dan de Microsoft-knop. */
export function lichteLogin(url: URL, headers: Headers, env: Record<string, string | undefined> = process.env): boolean {
  if (url.pathname !== "/login") return false;
  // Navigeren binnen de werkplek en serveracties halen de gewone pagina op; die vragen geen document. Next.js haalt de
  // eigen rsc-kop weg vóór de proxy, daarom kijken we naar wat de browser zelf meestuurt.
  const doel = headers.get("sec-fetch-dest");
  if (doel ? doel !== "document" : !headers.get("accept")?.includes("text/html")) return false;
  if (/Homebase(?:Desktop|Blood)\//.test(headers.get("user-agent") ?? "")) return false;
  if (["fout", "error", "gewoon"].some((name) => url.searchParams.has(name))) return false;
  const microsoft = Boolean(env.AUTH_MICROSOFT_ENTRA_ID_ID && env.AUTH_MICROSOFT_ENTRA_ID_ISSUER);
  const testlogin = env.AUTH_DEV_LOGIN === "true" && !env.WEBSITE_SITE_NAME && env.NODE_ENV !== "production";
  return microsoft && !testlogin && !(env.ADMIN_SSO_URL && oudeRouteOpen(true, new Date(), oudeLoginTot(env.OUDE_LOGIN_TOT)));
}
