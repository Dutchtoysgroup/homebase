import Link from "next/link";
import { adminOverview } from "@/lib/admin";
import { usageStatistics } from "@/lib/usage";
import { usageEnabled } from "@/lib/usage-model";
import { UsageOverview } from "@/components/UsageOverview";
import { requireUser } from "@/lib/session";
import { LEVEL_LABELS } from "@/lib/permissions";
import {
  adminCreateTeam,
  adminSetActive,
  adminSetMember,
  createTestUserAction,
  renameSharedSpace,
  saveLabAction,
  saveOnboardingAction,
  startViewAsAction,
  trashSharedSpace,
} from "@/app/actions";
import { listTestUsers } from "@/lib/test-users";
import { getOnboarding } from "@/lib/onboarding";
import { closureDays } from "@/lib/schedule";
import { ClosureDays } from "@/components/ClosureDays";
import { t } from "@/lib/teksten";
import { StartpakketForm } from "@/components/StartpakketForm";
import { alleStartpakketten } from "@/lib/startpakket";
import { isLeeg } from "@/lib/startpakket-model";
import { GiveOnboarding } from "@/components/GiveOnboarding";
import { WorkHandover } from "@/components/WorkHandover";
import { Activity, ArrowRight, ArrowRightLeft, CalendarOff, Eye, FlaskConical, ListChecks, ScrollText, Trash2, UserCheck, Users, UsersRound } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { SpaceIconPicker } from "@/components/SpaceIconPicker";
import { SettingsHeader } from "@/components/SettingsHeader";
import { labsOverzicht } from "@/lib/labs";
import { LAB_FASES, faseNaam } from "@/lib/labs-model";

export const metadata = { title: "Beheer" };

const ACTIONS: Record<string, string> = {
  "beheerder.inzage": "Bekeek als beheerder (vóór 29-11-2026)",
  "gebruiker.uitgezet": "Zette account uit",
  "gebruiker.aangezet": "Zette account aan",
  "teamruimte.gemaakt": "Maakte team",
  "teamruimte.lid": "Wijzigde lid van team",
  "teamruimte.hernoemd": "Hernoemde team",
  "teamruimte.icoon": "Wijzigde icoon van team",
  "teamruimte.verwijderd": "Verwijderde team",
  "teamruimte.teruggezet": "Zette team terug",
  "werk.overgedragen": "Droeg werk over",
  "werk.vertrek_overgedragen": "Droeg werk over bij vertrek",
  "teamruimte.werk_overgedragen": "Droeg werk in een team over",
  "bord.eigenaar": "Wijzigde de eigenaar van een bord",
  "bord.gearchiveerd": "Archiveerde een bord",
  "bord.teruggezet": "Zette een bord terug uit het archief",
  "bord.overstap": "Werkte de overstapchecklist van een bord bij",
  "notion.import": "Importeerde uit Notion",
  "teamverzoek.gevraagd": "Vroeg om bij een team te horen",
  "teamverzoek.goedgekeurd": "Keurde een verzoek voor een team goed",
  "teamverzoek.afgewezen": "Wees een verzoek voor een team af",
  "startpakket.aangepast": "Paste het startpakket van een team aan",
  "startchecklist.aangepast": "Paste de startchecklist aan",
  "startchecklist.uitgedeeld": "Gaf de startchecklist aan iedereen",
  "testgebruiker.gemaakt": "Maakte een testgebruiker",
  "bekijkals.gestart": "Begon Bekijk als",
  "bekijkals.gestopt": "Stopte Bekijk als",
  "bekijkals.actie": "Deed iets tijdens Bekijk als",
  "labs.aangepast": t("labs.beheer.log"),
  "labs.zelf": t("labs.beheer.logZelf"),
};

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" }) : "nooit";


export default async function AdminPage() {
  const user = await requireUser();
  if (!user.isAdmin) {
    return (
      <article className="page page-plain">
        <SettingsHeader isAdmin={false} />
        <h2>Geen toegang</h2>
        <p className="muted">Alleen beheerders kunnen deze pagina zien.</p>
      </article>
    );
  }
  const [{ people, teams, recentLog }, onboarding, closures, usage, testUsers, labs, pakketten] = await Promise.all([
    adminOverview(user),
    getOnboarding(),
    closureDays(),
    usageEnabled() ? usageStatistics(user) : null,
    listTestUsers(user),
    labsOverzicht(user),
    alleStartpakketten(user),
  ]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  const stats = [
    { label: "Actieve gebruikers", value: people.filter((p) => p.active).length, icon: UserCheck },
    { label: "Teamruimtes", value: teams.length, icon: UsersRound },
  ];

  return (
    <article className="page page-plain">
      <SettingsHeader isAdmin>Gebruikers, teams en het beheerlog van Homebase. Privé-ruimtes zijn ook voor beheerders privé.</SettingsHeader>

      <div className="stats">
        {stats.map(({ label, value, icon: Icon }) => (
          <div className="stat" key={label}>
            <span className="stat-label"><Icon aria-hidden /> {label}</span>
            <span className="stat-value">{value}</span>
          </div>
        ))}
      </div>

      {usage && (
      <section className="section">
      <h2><Activity aria-hidden /> {t("gebruik.titel")}</h2>
      <UsageOverview weeks={usage.weeks} activeUsers={usage.activeUsers} boards={usage.boards} feedback={usage.feedback} />
      </section>
      )}

      <section className="section">
      <h2><Users aria-hidden /> Gebruikers</h2>
      <div className="tablewrap">
        <table className="list">
          <thead>
            <tr><th>Naam</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td>
                  <span style={{ fontWeight: 500 }}>{p.name}</span> {p.isAdmin && <span className="tag">Beheerder</span>}{" "}
                  {p.isTest && <span className="tag neutral">{t("testgebruikers.tag")}</span>}
                  <div className="muted" style={{ fontSize: 12.5 }}>{p.email}</div>
                </td>
                <td>{p.active ? <span className="tag">Actief</span> : <span className="tag neutral">Uitgezet</span>}</td>
                <td style={{ textAlign: "right" }}>
                  {p.id !== user.id && (
                    <form action={adminSetActive}>
                      <input type="hidden" name="userId" value={p.id} />
                      <input type="hidden" name="active" value={String(!p.active)} />
                      <SubmitButton className={"btn small" + (p.active ? " danger" : "")}>{p.active ? "Uitzetten" : "Aanzetten"}</SubmitButton>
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
      <h2><FlaskConical aria-hidden /> {t("testgebruikers.titel")}</h2>
      <p className="muted">{t("testgebruikers.uitleg")}</p>
      {testUsers.length === 0 ? (
        <div className="empty-state">{t("testgebruikers.geen")}</div>
      ) : (
        <div className="test-users">
          {testUsers.map((tu) => (
            <form key={tu.id} action={startViewAsAction} className="row">
              <input type="hidden" name="userId" value={tu.id} />
              <span style={{ flex: 1 }}>
                <span style={{ fontWeight: 500 }}>{tu.name}</span> {tu.isAdmin && <span className="tag">Beheerder</span>}{" "}
                {!tu.active && <span className="tag neutral">Uitgezet</span>}
              </span>
              <SubmitButton className="btn small" disabled={!tu.active}>
                <Eye aria-hidden /> {t("bekijkAls.knop")}
              </SubmitButton>
            </form>
          ))}
        </div>
      )}
      <form action={createTestUserAction} className="test-user-form">
        <input
          autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
          type="text" name="name" placeholder={t("testgebruikers.naamVoorbeeld")} aria-label={t("testgebruikers.naam")}
          required maxLength={80}
        />
        <label className="row-check">
          <input type="checkbox" name="isAdmin" /> {t("testgebruikers.beheerder")}
        </label>
        {teams.some((tm) => tm.canManage) && (
          <fieldset>
            <legend>{t("testgebruikers.ruimtes")}</legend>
            {teams.filter((tm) => tm.canManage).map((tm) => (
              <div key={tm.id} className="row">
                <label className="row-check" style={{ flex: 1 }}>
                  <input type="checkbox" name="spaceId" value={tm.id} /> {tm.icon && <span aria-hidden>{tm.icon}</span>} {tm.name}
                </label>
                <select name={`level-${tm.id}`} aria-label={`Rechten in ${tm.name}`} defaultValue="edit">
                  <option value="read">{LEVEL_LABELS.read}</option>
                  <option value="comment">{LEVEL_LABELS.comment}</option>
                  <option value="edit">{LEVEL_LABELS.edit}</option>
                  <option value="full">{LEVEL_LABELS.full}</option>
                </select>
              </div>
            ))}
          </fieldset>
        )}
        <div className="row">
          <SubmitButton className="btn primary">{t("testgebruikers.maken")}</SubmitButton>
        </div>
      </form>
      </section>

      <section className="section" aria-labelledby="labs">
      <h2 id="labs"><FlaskConical aria-hidden /> {t("labs.beheer.titel")}</h2>
      <p className="muted">{t("labs.beheer.uitleg")}</p>
      <div style={{ display: "grid", gap: 8 }}>
      {labs.map((lab) => {
        const testerIds = new Set(lab.testers.map((x) => x.id));
        const kandidaten = people.filter((p) => p.active || testerIds.has(p.id));
        return (
          // De sleutel volgt de opgeslagen stand: na Opslaan zet React het formulier terug, en een keuzelijst houdt anders zijn oude standaard.
          <form key={`${lab.flag}:${lab.fase}:${lab.nieuw}:${[...testerIds].join(",")}`} action={saveLabAction} className="panel-card test-user-form" style={{ maxWidth: "none", marginTop: 0 }}>
            <input type="hidden" name="flag" value={lab.flag} />
            <div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <b>{lab.naam}</b>
                <span className={"tag" + (lab.aantalAan ? "" : " neutral")}>
                  {t("labs.aantalAan", { aantal: lab.aantalAan === 1 ? t("labs.mens") : t("labs.mensen", { aantal: lab.aantalAan }) })}
                </span>
              </div>
              <div className="muted" style={{ fontSize: 13.5 }}>{lab.uitleg}</div>
            </div>
            <label className="row">
              <span style={{ minWidth: 110 }}>{t("labs.fase")}</span>
              <select name="fase" defaultValue={lab.fase}>
                {LAB_FASES.map((f) => (
                  <option key={f} value={f}>{faseNaam(f)}</option>
                ))}
              </select>
            </label>
            <fieldset>
              <legend>{t("labs.testers")}</legend>
              <div style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
                {kandidaten.map((p) => (
                  <label key={p.id} className="row-check">
                    <input type="checkbox" name="testers" value={p.id} defaultChecked={testerIds.has(p.id)} /> {p.name}
                    {p.isTest && <span className="tag neutral">{t("testgebruikers.tag")}</span>}
                    {!p.active && <span className="tag neutral">Uitgezet</span>}
                  </label>
                ))}
              </div>
            </fieldset>
            {lab.nieuw !== undefined && (
              <label className="row-check">
                <input type="hidden" name="nieuwVeld" value="1" />
                <input type="checkbox" name="nieuw" defaultChecked={lab.nieuw} /> {t("labs.beheer.nieuw")}
              </label>
            )}
            {lab.zelfUitgezet.length > 0 && (
              <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>{t("labs.zelfUitgezet", { namen: lab.zelfUitgezet.map((x) => x.name).join(", ") })}</p>
            )}
            <div className="row">
              <SubmitButton className="btn primary">{t("labs.beheer.opslaan")}</SubmitButton>
            </div>
          </form>
        );
      })}
      </div>
      </section>

      <section className="section">
      <h2><UsersRound aria-hidden /> Teams</h2>
      <p className="muted">Alleen de teams waar je zelf lid van bent. Ruimtes van anderen blijven ook voor beheerders dicht.</p>
      {teams.length === 0 && <div className="empty-state">Je bent nog geen lid van een team.</div>}
      <div style={{ display: "grid", gap: 8 }}>
      {teams.map((t) => (
        <details className="panel" key={t.id}>
          <summary>{t.icon && <span aria-hidden>{t.icon}</span>}{t.name} <span className="tag neutral">{t.members.length} {t.members.length === 1 ? "lid" : "leden"}</span></summary>
          <div>
            {t.canManage ? (<>
            <div className="team-admin">
              <div className="row">
                <SpaceIconPicker spaceId={t.id} initial={t.icon} name={t.name} />
                <form action={renameSharedSpace} className="row" style={{ flex: "1 1 280px" }}>
                  <input type="hidden" name="spaceId" value={t.id} />
                  <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" type="text" name="name" defaultValue={t.name} aria-label={`Naam van ${t.name}`} required maxLength={80} style={{ flex: "1 1 200px", maxWidth: 320 }} />
                  <SubmitButton className="btn small">Naam opslaan</SubmitButton>
                </form>
              </div>
              <div className="row">
                <Link href={`/ruimte/${t.id}`} className="btn small ghost">Ruimte openen <ArrowRight aria-hidden /></Link>
                <form action={trashSharedSpace} style={{ marginLeft: "auto" }}>
                  <input type="hidden" name="spaceId" value={t.id} />
                  <input type="hidden" name="back" value="/instellingen/beheer" />
                  <ConfirmSubmit className="btn small danger"><Trash2 aria-hidden /> Verwijderen</ConfirmSubmit>
                </form>
              </div>
            </div>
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
                <SubmitButton className="btn small">Opslaan</SubmitButton>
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
              <SubmitButton className="btn primary">Toevoegen</SubmitButton>
            </form>
            </>) : (
              <p className="muted" style={{ margin: 0 }}>
                Je bent lid zonder volledige toegang. De naam, het icoon en de leden beheert iemand met volledige toegang.
              </p>
            )}
          </div>
        </details>
      ))}
      </div>
      <form action={adminCreateTeam} className="row" style={{ marginTop: 12 }}>
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" type="text" name="name" id="team-name" placeholder="Bijvoorbeeld Social Media Hub" aria-label="Naam van het team" required style={{ flex: "1 1 260px", maxWidth: 360 }} />
        <SubmitButton className="btn">Team maken</SubmitButton>
      </form>
      </section>

      <section className="section">
      <h2><ListChecks aria-hidden /> Startchecklist voor nieuwe collega&apos;s</h2>
      <p className="muted">
        {t("startstappen.uitleg")}
      </p>
      <form action={saveOnboardingAction} className="onboarding-form">
        <label className="row-check">
          <input type="checkbox" name="enabled" defaultChecked={onboarding.enabled} /> Nieuwe collega&apos;s krijgen de checklist
        </label>
        <label>
          Stappen (één per regel)
          <textarea name="items" rows={Math.min(14, onboarding.items.length + 2)} defaultValue={onboarding.items.join("\n")} />
        </label>
        <p className="muted">{t("startstappen.paginaHulp")}</p>
        <label>
          {t("startstappen.paginaTitel")}
          <input name="title" defaultValue={onboarding.title} maxLength={120} required />
        </label>
        <label>
          {t("startstappen.paginaUitleg")}
          <input name="intro" defaultValue={onboarding.intro} maxLength={500} />
        </label>
        <div className="row">
          <SubmitButton className="btn primary">Opslaan</SubmitButton>
          <GiveOnboarding />
        </div>
      </form>
      </section>

      <section className="section" id="startpakket">
      <h2><UsersRound aria-hidden /> {t("startpakket.titel")}</h2>
      <p className="muted">{t("startpakket.beheerUitleg")}</p>
      {pakketten.map((p) => (
        <details className="panel" key={p.teamId}>
          <summary>
            <b>{p.team}</b> <span className="muted">{!p.pakket.aan ? t("startpakket.uit") : isLeeg(p.pakket) ? t("startpakket.leeg") : t("startpakket.aantal", { lijsten: p.pakket.lijsten.length, stappen: p.pakket.stappen.length })}</span>
          </summary>
          <div><StartpakketForm info={p} /></div>
        </details>
      ))}
      </section>

      <section className="section">
      <h2><CalendarOff aria-hidden /> {t("sluiting.titel")}</h2>
      <p className="muted">{t("sluiting.uitleg")}</p>
      <ClosureDays initial={closures} />
      </section>

      <section className="section">
      <h2><ArrowRightLeft aria-hidden /> Werk overdragen bij vertrek</h2>
      <p className="muted">In één keer: open items en subitems, automatiseringen en borden in alle teams gaan naar een opvolger. Wat privé is, blijft altijd privé.</p>
      <WorkHandover people={people.map((p) => ({ id: p.id, name: p.name, active: p.active }))} />
      </section>


      <section className="section">
      <h2><ScrollText aria-hidden /> Beheerlog</h2>
      <p className="muted">Elke beheeractie. Dit log wordt nooit door de app verwijderd.</p>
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
