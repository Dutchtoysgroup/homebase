import { cookies } from "next/headers";
import { appearanceAttributes, parseAppearance, THEME_COOKIE } from "@/lib/theme";
import page from "./login.generated.json";

/**
 * De inlogpagina als één vast document, zonder React (scripts/build-login.tsx). Ziet er precies zo uit als
 * src/app/login/page.tsx. De proxy toont hem op /login als er alleen een Microsoft-knop nodig is; in de andere
 * gevallen (foutmelding, desktop-app, testlogin, oude route) blijft de gewone pagina staan. Er gaat niets van de
 * gebruiker in, alleen de keuze voor licht of donker en het kleurschema.
 */
export async function GET() {
  const attributes = appearanceAttributes(parseAppearance((await cookies()).get(THEME_COOKIE)?.value));
  const look = Object.entries(attributes).map(([name, value]) => `${name}="${value}"`).join(" ");
  return new Response(page.html.replace('data-uiterlijk=""', look), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": [
        "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'self'",
        `script-src '${page.script}'`, `style-src '${page.style}'`,
      ].join("; "),
    },
  });
}
