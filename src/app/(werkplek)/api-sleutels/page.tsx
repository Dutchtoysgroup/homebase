import { requireUser } from "@/lib/session";
import { listApiTokens } from "@/lib/api/tokens";
import { revokeApiTokenAction } from "@/app/actions";
import { NewToken } from "./NewToken";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "API-sleutels" };

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" }) : "Nog niet";

export default async function ApiKeysPage() {
  const user = await requireUser();
  const tokens = await listApiTokens(user);
  const base = process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com";
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>API en MCP</h1>
        <p className="muted">
          Met een API-sleutel kan een programma of AI-assistent in Homebase alles doen wat jij kunt, namens jou: pagina&apos;s lezen en
          schrijven, databases vullen, taken afvinken. Niet meer dan jij mag. Deel een sleutel met niemand.
        </p>
      </header>

      <section className="section">
        <h2>Nieuwe sleutel</h2>
        <NewToken />
      </section>

      <section className="section">
        <h2>Je sleutels</h2>
        {tokens.length === 0 && <div className="empty-state">Je hebt nog geen sleutels.</div>}
        {tokens.length > 0 && (
          <div className="tablewrap">
            <table className="list">
              <thead><tr><th>Naam</th><th>Sleutel</th><th>Gemaakt</th><th>Laatst gebruikt</th><th></th></tr></thead>
              <tbody>
                {tokens.map((t) => (
                  <tr key={t.id}>
                    <td style={{ fontWeight: 500 }}>{t.name}</td>
                    <td className="muted"><code>{t.prefix}…</code></td>
                    <td className="muted">{fmt(t.createdAt)}</td>
                    <td className="muted">{fmt(t.lastUsedAt)}</td>
                    <td style={{ textAlign: "right" }}>
                      <form action={revokeApiTokenAction}>
                        <input type="hidden" name="tokenId" value={t.id} />
                        <SubmitButton className="btn small danger">Intrekken</SubmitButton>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="section">
        <h2>Zo gebruik je hem</h2>
        <p><b>Claude (claude.ai of de app):</b> geen sleutel nodig. Homebase zit in de koppeling <i>DTG Platform</i>, als tools die met <code>homebase__</code> beginnen.</p>
        <p><b>Claude Code:</b></p>
        <pre><code>{`claude mcp add --transport http homebase ${base}/api/mcp --header "Authorization: Bearer hb_…"`}</code></pre>
        <p><b>Eigen script (REST):</b> elke actie is <code>POST {base}/api/v1/&lt;actie&gt;</code> met JSON. De lijst staat op{" "}
          <a href="/api/v1/openapi.json">/api/v1/openapi.json</a>.</p>
        <pre><code>{`curl -X POST ${base}/api/v1/search_pages \\
  -H "Authorization: Bearer hb_…" -H "Content-Type: application/json" \\
  -d '{"query": "notulen"}'`}</code></pre>
      </section>
    </article>
  );
}
