import { requireUser } from "@/lib/session";
import { listApiTokens } from "@/lib/api/tokens";
import { revokeApiTokenAction, revokeOAuthConnection } from "@/app/actions";
import { listConnections } from "@/lib/oauth";
import { CopyField } from "./CopyField";
import { NewToken } from "./NewToken";
import { SubmitButton } from "@/components/SubmitButton";
import { SettingsHeader } from "@/components/SettingsHeader";

export const metadata = { title: "API en MCP" };

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" }) : "Nog niet";

export default async function ApiKeysPage() {
  const user = await requireUser();
  const [tokens, connections] = await Promise.all([listApiTokens(user), listConnections(user)]);
  const base = process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com";
  return (
    <article className="page page-plain">
      <SettingsHeader isAdmin={user.isAdmin}>
          Met een API-sleutel kan een programma of AI-assistent in Homebase alles doen wat jij kunt, namens jou: pagina&apos;s lezen en
          schrijven, databases vullen, taken afvinken. Niet meer dan jij mag. Deel een sleutel met niemand.
      </SettingsHeader>

      <section className="section">
        <h2>Claude koppelen (aanbevolen)</h2>
        <p className="muted" style={{ marginTop: 0 }}>Werkt in Claude Chat, Cowork en Claude Code. Geen sleutel nodig: je logt in en geeft toestemming.</p>
        <CopyField value={`${base}/mcp`} label="Connector-URL" />
        <ol className="steps">
          <li>Ga in Claude naar <b>Instellingen → Connectors</b> en kies <b>Aangepaste connector toevoegen</b>.</li>
          <li>Naam: <b>Homebase</b>. URL: plak het adres hierboven. Laat de geavanceerde instellingen leeg.</li>
          <li>Klik op <b>Verbinden</b>, log in met je dashboard-account en klik op <b>Toestaan</b>.</li>
        </ol>
        <p className="muted" style={{ fontSize: 13.5 }}>
          In een team- of Enterprise-account voegt een beheerder de connector één keer toe voor de organisatie; daarna koppelt
          iedereen zelf met zijn eigen account. In Claude Code: <code>claude mcp add --transport http homebase {base}/mcp</code>, daarna <code>/mcp</code> om in te loggen.
        </p>
      </section>

      <section className="section">
        <h2>Gekoppelde apps</h2>
        {connections.length === 0 && <div className="empty-state">Nog geen apps gekoppeld.</div>}
        {connections.length > 0 && (
          <div className="tablewrap">
            <table className="list">
              <thead><tr><th>App</th><th>Gekoppeld</th><th>Laatst gebruikt</th><th></th></tr></thead>
              <tbody>
                {connections.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 500 }}>{c.clientName || "Onbekende app"}</td>
                    <td className="muted">{fmt(c.createdAt)}</td>
                    <td className="muted">{fmt(c.lastUsedAt)}</td>
                    <td style={{ textAlign: "right" }}>
                      <form action={revokeOAuthConnection}>
                        <input type="hidden" name="connectionId" value={c.id} />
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
        <h2>Nieuwe API-sleutel</h2>
        <p className="muted" style={{ marginTop: 0 }}>Voor eigen scripts, of een MCP-client die geen OAuth kent.</p>
        <NewToken />
      </section>

      <section className="section">
        <h2>Je API-sleutels</h2>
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
        <p><b>Via de DTG Platform-koppeling:</b> Homebase zit daar ook in, als tools die met <code>homebase__</code> beginnen.</p>
        <p><b>MCP met een sleutel:</b></p>
        <pre><code>{`claude mcp add --transport http homebase ${base}/mcp --header "Authorization: Bearer hb_…"`}</code></pre>
        <p><b>Eigen script (REST):</b> elke actie is <code>POST {base}/api/v1/&lt;actie&gt;</code> met JSON. De lijst staat op{" "}
          <a href="/api/v1/openapi.json">/api/v1/openapi.json</a>.</p>
        <pre><code>{`curl -X POST ${base}/api/v1/search_pages \\
  -H "Authorization: Bearer hb_…" -H "Content-Type: application/json" \\
  -d '{"query": "notulen"}'`}</code></pre>
      </section>
    </article>
  );
}
