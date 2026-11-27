import Link from "next/link";
import { adminOverview } from "@/lib/admin";
import { requireUser } from "@/lib/session";
import { LEVEL_LABELS } from "@/lib/permissions";
import { adminCreateTeam, adminSetActive, adminSetMember, adminTransfer } from "@/app/actions";
import { ArrowRight, ArrowRightLeft, Download, FileText, ScrollText, UserCheck, Users, UsersRound } from "lucide-react";

export const metadata = { title: "Beheer" };

const ACTIONS: Record<string, string> = {
  "beheerder.inzage": "Bekeek als beheerder",
  "gebruiker.uitgezet": "Zette account uit",
  "gebruiker.aangezet": "Zette account aan",
  "teamruimte.gemaakt": "Maakte teamruimte",
  "teamruimte.lid": "Wijzigde lid van teamruimte",
  "werk.overgedragen": "Droeg werk over",
  "notion.import": "Importeerde uit Notion",
};

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" }) : "nooit";

export default async function AdminPage() {
  const user = await requireUser();
  if (!user.isAdmin) {
    return (
      <article className="page page-plain">
        <h1 className="title-input">Geen toegang</h1>
        <p className="muted">Alleen beheerders kunnen deze pagina zien.</p>
      </article>
    );
  }
  const { people, teams, recentLog } = await adminOverview(user);
  const names = new Map(people.map((p) => [p.id, p.name]));
  const stats = [
    { label: "Actieve gebruikers", value: people.filter((p) => p.active).length, icon: UserCheck },
    { label: "Teamruimtes", value: teams.length, icon: UsersRound },
    { label: "Pagina's", value: people.reduce((n, p) => n + (p.pageCount ?? 0), 0), icon: FileText },
    { label: "Inzages (recent)", value: recentLog.filter((l) => l.action === "beheerder.inzage").length, icon: ScrollText },
  ];

  return (
    <article className="page page-plain page-wide">
      <header className="page-head">
        <h1>Beheer</h1>
        <p className="muted">Gebruikers, teamruimtes en het inzagelog van Homebase.</p>
      </header>

      <div className="stats">
        {stats.map(({ label, value, icon: Icon }) => (
          <div className="stat" key={label}>
            <span className="stat-label"><Icon aria-hidden /> {label}</span>
            <span className="stat-value">{value}</span>
          </div>
        ))}
      </div>

      <section className="section">
      <h2><Users aria-hidden /> Gebruikers</h2>
      <div className="tablewrap">
        <table className="list">
          <thead>
            <tr><th>Naam</th><th>Laatst ingelogd</th><th>Pagina&apos;s</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td>
                  <span style={{ fontWeight: 500 }}>{p.name}</span> {p.isAdmin && <span className="tag">Beheerder</span>}
                  <div className="muted" style={{ fontSize: 12.5 }}>{p.email}</div>
                </td>
                <td className="muted">{fmt(p.lastLoginAt)}</td>
                <td>
                  <Link href={`/beheer/gebruiker/${p.id}`} className="btn ghost small">{p.pageCount ?? 0} bekijken</Link>
                </td>
                <td>{p.active ? <span className="tag">Actief</span> : <span className="tag neutral">Uitgezet</span>}</td>
                <td style={{ textAlign: "right" }}>
                  {p.id !== user.id && (
                    <form action={adminSetActive}>
                      <input type="hidden" name="userId" value={p.id} />
                      <input type="hidden" name="active" value={String(!p.active)} />
                      <button className={"btn small" + (p.active ? " danger" : "")} type="submit">{p.active ? "Uitzetten" : "Aanzetten"}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </section>

      <section className="section">
      <h2><UsersRound aria-hidden /> Teamruimtes</h2>
      <div style={{ display: "grid", gap: 8 }}>
      {teams.map((t) => (
        <details className="panel" key={t.id}>
          <summary>{t.name} <span className="tag neutral">{t.members.length} leden</span></summary>
          <div>
            {t.members.map((m) => (
              <form key={m.id} action={adminSetMember} className="row">
                <input type="hidden" name="spaceId" value={t.id} />
                <input type="hidden" name="userId" value={m.id} />
                <span style={{ flex: 1 }}>{m.name}</span>
                <select name="level" aria-label={`Rechten van ${m.name}`} defaultValue={m.level}>
                  <option value="read">{LEVEL_LABELS.read}</option>
                  <option value="comment">{LEVEL_LABELS.comment}</option>
                  <option value="edit">{LEVEL_LABELS.edit}</option>
                  <option value="full">{LEVEL_LABELS.full}</option>
                  <option value="remove">Verwijderen uit ruimte</option>
                </select>
                <button className="btn small" type="submit">Opslaan</button>
              </form>
            ))}
            <form action={adminSetMember} className="row">
              <input type="hidden" name="spaceId" value={t.id} />
              <select name="userId" aria-label="Nieuw lid">
                {people.filter((p) => p.active && !t.members.some((m) => m.id === p.id)).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input type="hidden" name="level" value="edit" />
              <button className="btn primary" type="submit">Toevoegen</button>
            </form>
          </div>
        </details>
      ))}
      </div>
      <form action={adminCreateTeam} className="row" style={{ marginTop: 12 }}>
        <input type="text" name="name" id="team-name" placeholder="Bijvoorbeeld Social Media Hub" aria-label="Naam van de teamruimte" required style={{ flex: "1 1 260px", maxWidth: 360 }} />
        <button className="btn" type="submit">Teamruimte maken</button>
      </form>
      </section>

      <section className="section">
      <h2><ArrowRightLeft aria-hidden /> Werk overdragen bij vertrek</h2>
      <p className="muted">Alle pagina&apos;s uit iemands privé-ruimte komen onder één nieuwe pagina &quot;Werk van …&quot; in de ruimte die je kiest.</p>
      <form action={adminTransfer} className="row">
        <select name="fromUserId" aria-label="Van wie">
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <span>naar</span>
        <select name="toSpaceId" aria-label="Naar welke ruimte">
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          {people.filter((p) => p.privateSpaceId).map((p) => <option key={p.privateSpaceId!} value={p.privateSpaceId!}>Privé van {p.name}</option>)}
        </select>
        <label className="row" style={{ gap: 4 }}>
          <input type="checkbox" name="deactivate" /> account daarna uitzetten
        </label>
        <button className="btn primary" type="submit">Overdragen</button>
      </form>
      </section>

      <section className="section">
      <h2><Download aria-hidden /> Importeren uit Notion</h2>
      <p className="muted">Werkplekken uit Notion overzetten, met subpagina&apos;s, databases en afbeeldingen.</p>
      <Link href="/beheer/import" className="btn">Naar importeren <ArrowRight aria-hidden /></Link>
      </section>

      <section className="section">
      <h2><ScrollText aria-hidden /> Inzagelog</h2>
      <p className="muted">Elke inzage door een beheerder in iets wat niet met hem gedeeld is, en elke beheeractie. Dit log wordt nooit door de app verwijderd.</p>
      <div className="tablewrap">
        <table className="list">
          <thead><tr><th>Wanneer</th><th>Wie</th><th>Wat</th><th>Van wie</th></tr></thead>
          <tbody>
            {recentLog.map((l) => (
              <tr key={l.id}>
                <td className="muted">{fmt(l.at)}</td>
                <td>{l.actorName}</td>
                <td>
                  {ACTIONS[l.action] ?? l.action}
                  {l.pageId && <> · <Link href={`/p/${l.pageId}`}>{l.pageTitle || "Naamloos"}</Link></>}
                </td>
                <td>{l.subjectUserId ? names.get(l.subjectUserId) ?? "—" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </section>
    </article>
  );
}
