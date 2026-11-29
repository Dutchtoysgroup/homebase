import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getUser } from "@/lib/access";
import { checkAuthorize } from "@/lib/oauth";
import { decideOAuth } from "@/app/actions";
import { HomebaseMark } from "@/components/Logo";
import { SubmitButton } from "@/components/SubmitButton";
import { Ban, Check, FileText, KeyRound, Lock } from "lucide-react";

export const metadata = { title: "App koppelen" };
export const dynamic = "force-dynamic";

/**
 * Toestemmingsscherm voor een app die Homebase wil gebruiken (bijvoorbeeld Claude als connector). Eerst inloggen
 * (via admin), dan Toestaan of Weigeren. Zie src/lib/oauth.ts.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const params = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => typeof e[1] === "string")).toString();

  const check = await checkAuthorize(params);
  if (!check.ok && !check.fatal) redirect(check.redirect);
  if (!check.ok) {
    return (
      <main className="center">
        <div className="auth-card">
          <HomebaseMark size={40} title="" />
          <h2>Koppelen lukt niet</h2>
          <p className="muted" style={{ margin: 0 }}>{check.message}</p>
        </div>
      </main>
    );
  }

  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : undefined;
  if (!user?.active) redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${qs}`)}`);

  const name = check.req.clientName;
  return (
    <main className="center">
      <div className="auth-card wide consent">
        <div className="consent-logos" aria-hidden>
          <span className="consent-app">{name.slice(0, 1).toUpperCase()}</span>
          <span className="consent-link" />
          <HomebaseMark size={40} title="" />
        </div>
        <h2><b>{name}</b> wil Homebase gebruiken</h2>
        <p className="muted" style={{ margin: 0 }}>Ingelogd als {user.name} ({user.email}).</p>
        <ul>
          <li><FileText aria-hidden /><span>Mag alles wat jij in Homebase kunt: pagina&apos;s lezen en schrijven, databases vullen, taken afvinken en delen.</span></li>
          <li><Lock aria-hidden /><span>Ziet niets wat jij niet ziet. Privé-ruimtes van anderen blijven dicht.</span></li>
          <li><KeyRound aria-hidden /><span>Intrekken kan altijd: zijbalk → <b>API en MCP</b> → Gekoppelde apps.</span></li>
        </ul>
        <p className="muted consent-redirect">Na toestemming ga je terug naar <code>{new URL(check.req.redirectUri).host}</code>.</p>
        <form action={decideOAuth} className="row consent-actions">
          <input type="hidden" name="q" value={qs} />
          <SubmitButton className="btn" name="decision" value="deny"><Ban aria-hidden /> Weigeren</SubmitButton>
          <SubmitButton className="btn primary" name="decision" value="allow"><Check aria-hidden /> Toestaan</SubmitButton>
        </form>
      </div>
    </main>
  );
}
