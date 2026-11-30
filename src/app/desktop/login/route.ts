import { auth } from "@/auth";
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
    return new Response(null, { status: 303, headers: { Location: `/login?next=${encodeURIComponent(terug)}`, "Cache-Control": "no-store" } });
  }
  if (!user.active) return new Response(null, { status: 303, headers: { Location: "/login?fout=uitgezet" } });

  const code = await issueDesktopCode(user.id, verzoek.challenge);
  return new Response(null, {
    status: 303,
    headers: { Location: loopbackUrl(verzoek, code), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
