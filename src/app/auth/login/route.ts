import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NEXT_COOKIE, nieuweState, safeNext, ssoConfig, STATE_COOKIE } from "@/lib/sso";

export const dynamic = "force-dynamic";

// Stap 1 van het aanmelden: een state voor deze browser, dan naar admin. Admin laat je aanmelden via het
// Marketing-dashboard en stuurt je met een ticket terug naar /auth/callback. Zie src/lib/sso.ts.
export async function GET(req: Request) {
  const cfg = ssoConfig();
  if (!cfg) redirect("/login?fout=sso-uit");
  const state = nieuweState();
  const jar = await cookies();
  // Waar je na het inloggen heen gaat (bijvoorbeeld terug naar het toestemmingsscherm van een connector).
  const next = safeNext(new URL(req.url).searchParams.get("next"));
  if (next) jar.set(NEXT_COOKIE, next, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/auth", maxAge: 15 * 60 });
  else jar.delete({ name: NEXT_COOKIE, path: "/auth" });
  jar.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // de terugkeer van admin is een gewone navigatie: lax stuurt de cookie dan mee
    path: "/auth",
    maxAge: 15 * 60,
  });
  redirect(`${cfg.adminUrl}/sso/homebase/start?state=${encodeURIComponent(state)}`);
}
