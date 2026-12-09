import { auth, entraEnabled, signIn } from "@/auth";
import { getUser } from "@/lib/access";
import { issueDesktopCode, loopbackUrl, parseDesktopLogin } from "@/lib/desktop-login";

export const dynamic = "force-dynamic";

// Inloggen in de desktop-app via de browser, stap 2 en 3 (zie src/lib/desktop-login.ts). Draait in de gewone browser:
// niet ingelogd → eerst de gewone inlog (met dit adres als terugkeeradres); wel ingelogd → een eenmalige code en
// door naar de app op 127.0.0.1.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const verzoek = parseDesktopLogin(url.searchParams);
  if (!verzoek) return new Response(null, { status: 303, headers: { Location: "/desktop/login/klaar?fout=verzoek" } });

  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : undefined;
  if (!user) {
    const terug = `/desktop/login?${new URLSearchParams({ poort: String(verzoek.poort), state: verzoek.state, challenge: verzoek.challenge })}`;
    // Knop "Inloggen met Microsoft" in de app (vanaf 1.49.0): meteen naar Microsoft, zonder het inlogscherm ertussen.
    if (url.searchParams.get("via") === "microsoft" && entraEnabled) await signIn("microsoft-entra-id", { redirectTo: terug });
    return new Response(null, { status: 303, headers: { Location: `/login?next=${encodeURIComponent(terug)}`, "Cache-Control": "no-store" } });
  }
  if (!user.active) return new Response(null, { status: 303, headers: { Location: "/login?fout=uitgezet" } });

  if (user.isTest) return new Response(null, { status: 303, headers: { Location: "/desktop/login/klaar?fout=verzoek" } });
  // De sessie in de app neemt de inlogroute van de browser over (voor de melding over de oude inlog).
  const code = await issueDesktopCode(user.id, verzoek.challenge, session?.loginVia ?? null);
  return new Response(null, {
    status: 303,
    headers: { Location: loopbackUrl(verzoek, code), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
