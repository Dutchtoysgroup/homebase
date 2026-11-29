import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { NEXT_COOKIE, safeNext, STATE_COOKIE } from "@/lib/sso";

export const dynamic = "force-dynamic";

// Stap 2: admin stuurt de browser hierheen met ?ticket=…. De controle (handtekening, state uit de cookie,
// eenmalig gebruik) gebeurt in de provider "sso" in src/auth.ts; die maakt ook het account aan.
export async function GET(request: Request) {
  const ticket = new URL(request.url).searchParams.get("ticket") ?? "";
  const next = safeNext((await cookies()).get(NEXT_COOKIE)?.value) ?? "/";
  try {
    await signIn("sso", { ticket, redirectTo: next });
  } catch (e) {
    unstable_rethrow(e); // de geslaagde aanmelding eindigt ook in een redirect
    if (!(e instanceof AuthError)) throw e;
    console.warn(`Aanmelden via SSO mislukt: ${e.type}`);
  } finally {
    const jar = await cookies();
    jar.delete({ name: STATE_COOKIE, path: "/auth" });
    jar.delete({ name: NEXT_COOKIE, path: "/auth" });
  }
  redirect("/login?fout=sso");
}
