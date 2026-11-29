import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { nieuweState, ssoConfig, STATE_COOKIE } from "@/lib/sso";

export const dynamic = "force-dynamic";

// Stap 1 van het aanmelden: een state voor deze browser, dan naar admin. Admin laat je aanmelden via het
// Marketing-dashboard en stuurt je met een ticket terug naar /auth/callback. Zie src/lib/sso.ts.
export async function GET() {
  const cfg = ssoConfig();
  if (!cfg) redirect("/login?fout=sso-uit");
  const state = nieuweState();
  (await cookies()).set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // de terugkeer van admin is een gewone navigatie: lax stuurt de cookie dan mee
    path: "/auth",
    maxAge: 15 * 60,
  });
  redirect(`${cfg.adminUrl}/sso/homebase/start?state=${encodeURIComponent(state)}`);
}
