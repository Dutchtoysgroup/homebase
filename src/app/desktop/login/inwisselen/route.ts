import { unstable_rethrow } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { desktopVersion, supportsBrowserLogin } from "@/lib/desktop-login";

export const dynamic = "force-dynamic";

/**
 * Inloggen in de desktop-app via de browser, stap 4 (zie src/lib/desktop-login.ts). Het venster van de app doet deze
 * POST zelf, met de code uit de browser en de verifier die alleen de app kent. NextAuth zet de inlogcookie dan in
 * de cookie-opslag van de app; de browser merkt er niets van.
 *
 * Alleen vanuit de app: een formulier op een andere website (login-CSRF, iemand onder het account van een ander laten
 * inloggen) komt met Sec-Fetch-Site cross-site of een vreemde Origin, en heeft niet de user-agent van de app.
 */
export async function POST(req: Request) {
  const fout = () => new Response(null, { status: 303, headers: { Location: "/login?fout=desktop", "Cache-Control": "no-store" } });

  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return fout();
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") {
    try {
      const host = new URL(origin).host;
      if (host !== req.headers.get("host") && host !== req.headers.get("x-forwarded-host")) return fout();
    } catch {
      return fout();
    }
  }
  if (!supportsBrowserLogin(desktopVersion(req.headers.get("user-agent")))) return fout();

  const form = await req.formData().catch(() => null);
  const code = String(form?.get("code") ?? "");
  const verifier = String(form?.get("verifier") ?? "");
  if (!code || !verifier) return fout();

  try {
    const naar = await signIn("desktop", { code, verifier, redirect: false, redirectTo: "/" });
    if (typeof naar === "string" && /[?&]error=/.test(naar)) return fout();
  } catch (e) {
    unstable_rethrow(e);
    if (!(e instanceof AuthError)) throw e;
    console.warn(`Inloggen in de app mislukt: ${e.type}`);
    return fout();
  }
  // 303: de app laadt de werkplek met GET (een 307 zou de POST herhalen).
  return new Response(null, { status: 303, headers: { Location: "/", "Cache-Control": "no-store" } });
}
