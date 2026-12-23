import { notFound } from "next/navigation";
import { ArrowRightLeft, ChevronRight, Crown, ListChecks, MailCheck, Settings2, ShieldOff, Trash2, UserPlus, Users } from "lucide-react";
import { renameSharedSpace, setSharedSpaceMember, setTeamLeadAction, trashSharedSpace } from "@/app/actions";
import { AccessError, listColleagues } from "@/lib/access";
import { LEVEL_LABELS } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getSharedSpace } from "@/lib/spaces";
import { SubmitButton } from "@/components/SubmitButton";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { SpaceIconPicker } from "@/components/SpaceIconPicker";
import { WorkHandover } from "@/components/WorkHandover";
import { StartpakketForm } from "@/components/StartpakketForm";
import { TeamVerzoekKnoppen } from "@/components/TeamVerzoekKnoppen";
import { startpakketVan } from "@/lib/startpakket";
import { openVerzoeken } from "@/lib/team-verzoek";
import { DeadlineMail } from "./DeadlineMail";
import { ApiAccess } from "./ApiAccess";
import { WorkspaceLink } from "@/components/Preload";
import { t } from "@/lib/teksten";
import { daysBeforeLabel } from "@/lib/digest-model";
import { teamOverview } from "@/lib/team-overview";
import { TeamOverviewView } from "./TeamOverview";

export const metadata = { title: "Team" };

const LEVEL_OPTIONS = ["read", "comment", "edit", "full"] as const;

export default async function SpacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await requireUser();

  let data;
  try {
    data = await getSharedSpace(user, id);
  } catch (e) {
    if (e instanceof AccessError) {
      return (
        <article className="page page-plain">
          <header className="page-head"><h1>Geen toegang</h1><p className="muted">{e.message}</p></header>
        </article>
      );
    }
    throw e;
  }
  const { space, canManage, members } = data;
  const leads = members.filter((m) => m.role === "lead");
  const memberIds = new Set(members.map((m) => m.id));
  const beslist = data.isLead || user.isAdmin;
  const [candidates, overview, verzoeken, startpakket] = await Promise.all([
    canManage ? listColleagues().then((all) => all.filter((c) => !memberIds.has(c.id))) : Promise.resolve([]),
    teamOverview(user, space.id),
    beslist ? openVerzoeken(user, space.id) : Promise.resolve([]),
    beslist ? startpakketVan(user, space.id).catch(() => null) : Promise.resolve(null),
  ]);

  return (
    <>
    <header className="topbar">
      <nav className="crumbs" aria-label={t("teampagina.kruimelpad")}>
        {/* Borden is het overzicht van al je teams, met de borden per team. */}
        <WorkspaceLink href="/borden">{t("teampagina.teams")}</WorkspaceLink>
        <span>
          <ChevronRight className="sep" aria-hidden />
          <span className="here" aria-current="page">{space.name}</span>
        </span>
      </nav>
    </header>
    <article className="page page-plain">
      <header className="page-head">
        <div className="row" style={{ flexWrap: "nowrap", gap: 10 }}>
          {canManage ? <SpaceIconPicker spaceId={space.id} initial={space.icon} name={space.name} /> : space.icon && <span className="space-icon" aria-hidden>{space.icon}</span>}
          <h1>{space.name}</h1>
        </div>
        <p className="muted">
          Team · {members.length} {members.length === 1 ? "lid" : "leden"}
          {leads.length > 0 && <> · Teamlead: {leads.map((l) => l.name).join(", ")}</>}. Leden zien alle pagina&apos;s en borden in dit team.
        </p>
      </header>

      {verzoeken.length > 0 && (
        <section className="section team-verzoeken">
          <h2><UserPlus aria-hidden /> {t("teamVerzoek.titel")}</h2>
          <ul>
            {verzoeken.map((v) => (
              <li key={v.id}>
                <span className="grow">
                  {t("teamVerzoek.melding", { naam: v.name, team: space.name })}
                  <span className="muted">, {t("teamVerzoek.sinds", { datum: new Date(v.gevraagdOp).toLocaleDateString("nl-NL", { day: "numeric", month: "long", timeZone: "Europe/Amsterdam" }) })}</span>
                </span>
                <TeamVerzoekKnoppen verzoekId={v.id} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* V3: eerst hoe het werk ervoor staat, daaronder het beheer. */}
      <TeamOverviewView data={overview} now={new Date()} />

      <h2 className="team-beheer"><Settings2 aria-hidden /> {t("teamOverzicht.beheer")}</h2>

      {canManage && (
        <form action={renameSharedSpace} className="row" style={{ marginBottom: 8 }}>
          <input type="hidden" name="spaceId" value={space.id} />
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" type="text" name="name" defaultValue={space.name} aria-label="Naam van het team" required maxLength={80} style={{ flex: "1 1 260px", maxWidth: 360 }} />
          <SubmitButton className="btn">Naam opslaan</SubmitButton>
        </form>
      )}

      <section className="section">
        <h2><Users aria-hidden /> Leden</h2>
        <div className="tablewrap">
          <table className="list">
            <thead><tr><th>Naam</th><th>Rechten</th><th>Rol</th><th></th></tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <span style={{ fontWeight: 500 }}>{m.name}</span>{m.id === user.id && <span className="muted"> (jij)</span>}
                    <div className="muted" style={{ fontSize: 12.5 }}>{m.email}</div>
                  </td>
                  <td>
                    {canManage ? (
                      <form action={setSharedSpaceMember} className="row" style={{ flexWrap: "nowrap" }}>
                        <input type="hidden" name="spaceId" value={space.id} />
                        <input type="hidden" name="userId" value={m.id} />
                        <select name="level" defaultValue={m.level} aria-label={`Rechten van ${m.name}`}>
                          {LEVEL_OPTIONS.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
                        </select>
                        <SubmitButton className="btn small">Opslaan</SubmitButton>
                      </form>
                    ) : (
                      <span className="tag neutral">{LEVEL_LABELS[m.level]}</span>
                    )}
                  </td>
                  <td>
                    {m.role === "lead" && <span className="tag"><Crown aria-hidden className="inline-icon" /> Teamlead</span>}
                    {canManage && (
                      <form action={setTeamLeadAction} style={{ display: "inline" }}>
                        <input type="hidden" name="spaceId" value={space.id} />
                        <input type="hidden" name="userId" value={m.id} />
                        <input type="hidden" name="lead" value={m.role === "lead" ? "false" : "true"} />
                        <SubmitButton className="btn small ghost">{m.role === "lead" ? "Geen teamlead meer" : "Maak teamlead"}</SubmitButton>
                      </form>
                    )}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {canManage && (
                      <form action={setSharedSpaceMember}>
                        <input type="hidden" name="spaceId" value={space.id} />
                        <input type="hidden" name="userId" value={m.id} />
                        <input type="hidden" name="level" value="remove" />
                        <SubmitButton className="btn small danger">{m.id === user.id ? "Verlaten" : "Verwijderen"}</SubmitButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {canManage && (
        <section className="section">
          <h2><UserPlus aria-hidden /> Collega toevoegen</h2>
          {candidates.length ? (
            <form action={setSharedSpaceMember} className="row">
              <input type="hidden" name="spaceId" value={space.id} />
              <select name="userId" aria-label="Collega" required style={{ flex: "1 1 240px", maxWidth: 320 }}>
                {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select name="level" defaultValue="edit" aria-label="Rechten">
                {LEVEL_OPTIONS.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
              </select>
              <SubmitButton className="btn primary">Toevoegen</SubmitButton>
            </form>
          ) : (
            <div className="empty-state">Iedereen die al eens heeft ingelogd, zit al in dit team.</div>
          )}
          <p className="muted" style={{ fontSize: 13 }}>Een collega verschijnt hier na de eerste keer inloggen in Homebase.</p>
        </section>
      )}

      {startpakket && (
        <section className="section" id="startpakket">
          <h2><ListChecks aria-hidden /> {t("startpakket.titel")}</h2>
          <p className="muted">{t("startpakket.uitleg")}</p>
          <StartpakketForm info={startpakket} />
        </section>
      )}

      <section className="section">
        <h2><MailCheck aria-hidden /> Deadlinemails</h2>
        <p className="muted">
          De standaard voor dit team. Een mail gaat alleen naar wie eigenaar is van een item, om 8 uur &apos;s ochtends, gebundeld in
          één mail per dag. Iedereen kan in Instellingen zelf afwijken, en onder elke mail staat &quot;Geen mails meer over dit bord&quot;.
        </p>
        {canManage ? (
          <DeadlineMail spaceId={space.id} on={space.deadlineMail} days={space.deadlineMailDays} />
        ) : (
          <p>{space.deadlineMail ? daysBeforeLabel(space.deadlineMailDays) + "." : "Staat (nog) uit voor dit team."}</p>
        )}
      </section>

      <section className="section">
        <h2><ShieldOff aria-hidden /> {t("api.ruimteTitel")}</h2>
        <p className="muted">{t("api.ruimteUitleg")}</p>
        {canManage ? <ApiAccess spaceId={space.id} blocked={space.apiBlocked} /> : <p>{space.apiBlocked ? t("api.afschermen") + "." : "Beschikbaar via de API en de MCP, met ieders eigen rechten."}</p>}
      </section>

      {canManage && members.length > 1 && (
        <section className="section">
          <h2><ArrowRightLeft aria-hidden /> Werk overdragen</h2>
          <p className="muted">
            Gaat iemand weg of wisselt het werk van eigenaar? In één keer gaan de open items en subitems, de automatiseringen
            en de borden van de ene collega in dit team naar de andere. Werk dat al klaar is, blijft zoals het is.
          </p>
          <WorkHandover spaceId={space.id} people={members.map((m) => ({ id: m.id, name: m.name }))} />
        </section>
      )}

      {canManage && (
        <section className="section">
          <h2><Trash2 aria-hidden /> Team verwijderen</h2>
          <p className="muted">
            Het team gaat met al zijn pagina&apos;s en borden naar de prullenbak en verdwijnt bij alle leden uit de zijbalk. Je kunt het
            30 dagen lang terugzetten vanuit de prullenbak; daarna is het definitief weg.
          </p>
          <form action={trashSharedSpace}>
            <input type="hidden" name="spaceId" value={space.id} />
            <ConfirmSubmit><Trash2 aria-hidden /> Team verwijderen</ConfirmSubmit>
          </form>
        </section>
      )}
    </article>
    </>
  );
}
