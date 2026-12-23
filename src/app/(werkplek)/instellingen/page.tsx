import { requireUser } from "@/lib/session";
import { WOORDENLIJST } from "@/lib/teksten";
import { getSettings } from "@/lib/settings";
import { saveSettings } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { SettingsHeader } from "@/components/SettingsHeader";
import { UPDATE_REMINDERS, UPDATE_REMINDER_TEXT } from "@/lib/update-reminder";
import { DEADLINE_MAILS, DEADLINE_MAIL_TEXT, DIGESTS, DIGEST_TEXT } from "@/lib/digest-model";
import { listMutedBoards } from "@/lib/mail-mutes";
import { clearAwayAction, removeCalendarFeedAction, removePushDeviceAction, resetCalendarFeedAction, saveAwayAction, setBoardMailMutedAction, veegRichtingAction, zelfLabAction } from "@/app/actions";
import { cookies } from "next/headers";
import { VEEG_COOKIE } from "@/lib/ui-prefs";
import { labVoor, mijnLabsVoor } from "@/lib/labs";
import { LabsLabel } from "@/components/Labs";
import { TodoPlek } from "@/components/NotitiesNaam";
import { getAway } from "@/lib/away";
import { getNotificationMail, getNotificationPush } from "@/lib/notification-mail";
import { PUSH_KINDS, isMailKind, pushKindLabel } from "@/lib/notification-mail-model";
import { listColleagues } from "@/lib/access";
import { shortDay } from "@/lib/away-model";
import { getCalendarFeed } from "@/lib/agenda-feed";
import { t } from "@/lib/teksten";
import { CopyField } from "@/components/CopyField";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { PushSettings } from "@/components/PushSettings";
import { listPushDevices } from "@/lib/push";
import { AvatarSettings } from "@/components/AvatarSettings";
import { initials } from "@/components/Sidebar";
import { getUserCached } from "@/lib/access";
import { DateInput } from "@/components/DateInput";
import { ThemeSettings } from "@/components/ThemeSettings";
import { VersionSettings } from "@/components/VersionSettings";
import pkg from "../../../../package.json";

export const metadata = { title: "Instellingen" };

export default async function SettingsPage() {
  const user = await requireUser();
  const [settings, muted, feed, away, colleagues, notifMail, pushDevices, notifPush, labs, alleenNotities] = await Promise.all([getSettings(user), listMutedBoards(user), getCalendarFeed(user), getAway(user), listColleagues(), getNotificationMail(user), listPushDevices(user), getNotificationPush(user), mijnLabsVoor(user), labVoor(user, "alleen-notities").catch(() => false)]);
  const veegOm = (await cookies()).get(VEEG_COOKIE)?.value === "om";
  const hasPhoto = Boolean((await getUserCached(user.id))?.avatarKey);
  return (
    <article className="page page-plain">
      <SettingsHeader isAdmin={user.isAdmin}>Alleen voor jou. Ze gelden overal waar je inlogt, ook in de app.</SettingsHeader>

      <section className="section" aria-labelledby="profielfoto">
        <h2 id="profielfoto">{t("profielfoto.titel")}</h2>
        <p className="muted settings-note">{t("profielfoto.uitleg")}</p>
        <AvatarSettings userId={user.id} initials={initials(user.name)} hasPhoto={hasPhoto} />
      </section>

      <section className="section" aria-labelledby="uiterlijk">
        <h2 id="uiterlijk">{t("uiterlijk.titel")}</h2>
        <p className="muted settings-note">{t("uiterlijk.uitleg")}</p>
        <ThemeSettings initial={{ theme: settings.theme, colorScheme: settings.colorScheme }} />
      </section>

      <form action={saveSettings} className="section settings-form">
        <h2>Weergave</h2>
        <label className="setting">
          <input type="checkbox" name="narrowPages" defaultChecked={settings.narrowPages} />
          <span>
            <b>Smallere pagina&apos;s</b>
            <span className="muted">
              Tekst in een smalle kolom in het midden, prettig om te lezen. Uit: pagina&apos;s gebruiken de hele breedte.
            </span>
          </span>
        </label>
        {/* Alleen notities (Labs): daar staan geen taken van borden. De keuze blijft bewaard voor als de flag weer uit gaat. */}
        {alleenNotities ? (
          settings.showAssigned && <input type="hidden" name="showAssigned" value="on" />
        ) : (
          <label className="setting">
            <input type="checkbox" name="showAssigned" defaultChecked={settings.showAssigned} />
            <span>
              <b>{t("toegewezen.titel")}</b>
              <span className="muted">{t("toegewezen.uitleg")}</span>
            </span>
          </label>
        )}

        <h2 id="meldingen">Herinneringen en mail</h2>
        <p className="muted settings-note">
          Een herinnering zet je zelf, met het belletje bij een taak of item (in <TodoPlek /> of in het itempaneel). Hij is alleen
          voor jou. Daarnaast krijg je meldingen bij deadlines van je taken, ook van taken op borden en in gedeelde databases
          waar je bij staat. Mail gaat naar {user.email}. Deadlinemails over items waar jij eigenaar van bent
          volgen je team; die staan voorlopig uit tot de teamlead ze aanzet. Mails over nieuwe meldingen en de
          overzichtsmail staan standaard uit; hieronder zet je ze aan.
        </p>
        <label className="setting">
          <input type="checkbox" name="deadlineReminders" defaultChecked={settings.deadlineReminders} />
          <span>
            <b>Herinneringen bij deadlines</b>
            <span className="muted">Een melding in Homebase (en in de app) de dag vóór en op de dag zelf, vanaf 8 uur.</span>
          </span>
        </label>
        <label className="setting">
          <input type="checkbox" name="reminderEmail" defaultChecked={settings.reminderEmail} />
          <span>
            <b>Herinneringen over je to-do&apos;s ook per mail</b>
            <span className="muted">Je eigen herinneringen ook als mail, en je to-do&apos;s die vandaag en morgen af moeten in de ochtendmail. Alleen als er iets is.</span>
          </span>
        </label>
        <h3 className="settings-sub">Deadlinemails over items waar jij eigenaar van bent</h3>
        <div className="setting-group" role="radiogroup" aria-label="Deadlinemails">
          {DEADLINE_MAILS.map((d) => (
            <label key={d} className="setting">
              <input type="radio" name="deadlineMail" value={d} defaultChecked={settings.deadlineMail === d} />
              <span>
                <b>{DEADLINE_MAIL_TEXT[d].label}</b>
                <span className="muted">{DEADLINE_MAIL_TEXT[d].help}</span>
              </span>
            </label>
          ))}
        </div>
        <h3 className="settings-sub">{t("meldingKanaal.titel")}</h3>
        <p className="muted settings-note">{t("meldingKanaal.uitleg")}</p>
        <input type="hidden" name="notificationMailForm" value="1" />
        <div className="tablewrap">
          <table className="list channel-table">
            <thead>
              <tr>
                <th>{t("meldingKanaal.soort")}</th>
                <th>{t("meldingKanaal.push")}</th>
                <th>{t("meldingKanaal.mail")}</th>
              </tr>
            </thead>
            <tbody>
              {PUSH_KINDS.map((k) => (
                <tr key={k}>
                  <td>{pushKindLabel(k)}</td>
                  <td>
                    <input type="checkbox" name={`push_${k}`} defaultChecked={notifPush[k]} aria-label={`${pushKindLabel(k)}: ${t("meldingKanaal.push")}`} />
                  </td>
                  <td>
                    {isMailKind(k) ? (
                      <input type="checkbox" name={`mail_${k}`} defaultChecked={notifMail[k]} aria-label={`${pushKindLabel(k)}: ${t("meldingKanaal.mail")}`} />
                    ) : (
                      <span className="muted small">{t("meldingKanaal.mailApart")}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="settings-sub">Overzichtsmail</h3>
        <div className="setting-group" role="radiogroup" aria-label="Overzichtsmail">
          {DIGESTS.map((d) => (
            <label key={d} className="setting">
              <input type="radio" name="digest" value={d} defaultChecked={settings.digest === d} />
              <span>
                <b>{DIGEST_TEXT[d].label}</b>
                <span className="muted">{DIGEST_TEXT[d].help}</span>
              </span>
            </label>
          ))}
        </div>

        <h2 id="updates">{t("versie.titel")}</h2>
        <VersionSettings version={pkg.version} />
        <h3 className="settings-sub" id="updatemeldingen">{t("versie.meldingen")}</h3>
        <p className="muted settings-note">
          Voor de Windows- en macOS-app. Nieuwe versies komen altijd op de achtergrond binnen en worden geïnstalleerd als
          je Homebase afsluit; hier kies je hoe vaak je een melding krijgt om meteen bij te werken.
        </p>
        <div className="setting-group" role="radiogroup" aria-labelledby="updatemeldingen">
          {UPDATE_REMINDERS.map((r) => (
            <label key={r} className="setting">
              <input type="radio" name="updateReminder" value={r} defaultChecked={settings.updateReminder === r} />
              <span>
                <b>{UPDATE_REMINDER_TEXT[r].label}</b>
                <span className="muted">{UPDATE_REMINDER_TEXT[r].help}</span>
              </span>
            </label>
          ))}
        </div>
        <div>
          <SubmitButton className="btn primary">Opslaan</SubmitButton>
        </div>
      </form>

      {labs.length > 0 && (
        <section className="section" aria-labelledby="labs">
          <h2 id="labs">{t("labs.mijn.titel")}</h2>
          <p className="muted settings-note">{t("labs.mijn.uitleg")}</p>
          <ul className="muted-boards">
            {labs.map((lab) => (
              <li key={lab.flag}>
                <span style={{ display: "grid", gap: 2 }}>
                  <span>
                    <b>{lab.naam}</b> <LabsLabel flag={lab.flag} />{" "}
                    {!lab.aan && <span className="tag neutral">{t("labs.mijn.uitgezet")}</span>}
                  </span>
                  <span className="muted" style={{ fontSize: 13.5 }}>{lab.uitleg}</span>
                </span>
                <form action={zelfLabAction}>
                  <input type="hidden" name="flag" value={lab.flag} />
                  <input type="hidden" name="aan" value={String(!lab.aan)} />
                  <SubmitButton className="btn ghost small">{lab.aan ? t("labs.mijn.uitzetten") : t("labs.mijn.aanzetten")}</SubmitButton>
                </form>
              </li>
            ))}
            {labs.some((l) => l.flag === "mobiel-duim" && l.aan) && (
              <li>
                <span style={{ display: "grid", gap: 2 }}>
                  <b>{t("vegen.richting")}</b>
                  <span className="muted" style={{ fontSize: 13.5 }}>{t("vegen.richtingUitleg", { nu: t(veegOm ? "vegen.om" : "vegen.gewoon") })}</span>
                </span>
                <form action={veegRichtingAction}>
                  <input type="hidden" name="om" value={String(!veegOm)} />
                  <SubmitButton className="btn ghost small">{t(veegOm ? "vegen.terugzetten" : "vegen.omdraaien")}</SubmitButton>
                </form>
              </li>
            )}
          </ul>
        </section>
      )}

      <section className="section" aria-labelledby="push">
        <h2 id="push">{t("push.titel")}</h2>
        <p className="muted settings-note">{t("push.uitleg")}</p>
        <PushSettings />
        {pushDevices.length > 0 && (
          <>
            <h3 className="settings-sub">{t("push.apparaten")}</h3>
            <ul className="muted-boards">
              {pushDevices.map((d) => (
                <li key={d.id}>
                  <span>
                    {d.device} <span className="muted">{t("push.sinds", { datum: new Date(d.createdAt).toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "medium" }) })}</span>
                  </span>
                  <form action={removePushDeviceAction}>
                    <input type="hidden" name="id" value={d.id} />
                    <SubmitButton className="btn ghost small">{t("push.verwijderen")}</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {muted.length > 0 && (
        <section className="section" aria-labelledby="stil">
          <h2 id="stil">Borden zonder mail</h2>
          <p className="muted settings-note">Over deze borden krijg je geen deadlinemails meer. Meldingen in Homebase komen wel.</p>
          <ul className="muted-boards">
            {muted.map((b) => (
              <li key={b.id}>
                <a href={`/p/${b.id}`}>{b.title || "Naamloos"}</a>
                <form action={setBoardMailMutedAction}>
                  <input type="hidden" name="databaseId" value={b.id} />
                  <input type="hidden" name="muted" value="false" />
                  <SubmitButton className="btn ghost small">Weer mails krijgen</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="section" aria-labelledby="afwezig">
        <h2 id="afwezig">{t("afwezig.titel")}</h2>
        <p className="muted settings-note">{t("afwezig.uitleg")}</p>
        {away.awayUntil && <p className="away-now">{t("afwezig.nu", { datum: shortDay(away.awayUntil) })}</p>}
        <form action={saveAwayAction} className="away-form">
          <label>
            <span>{t("afwezig.totLabel")}</span>
            <DateInput name="awayUntil" defaultValue={away.awayUntil ?? ""} aria-label={t("afwezig.totLabel")} />
          </label>
          <label>
            <span>{t("afwezig.vervanger")}</span>
            <select name="standInId" defaultValue={away.standIn?.id ?? ""}>
              <option value="">{t("afwezig.geenVervanger")}</option>
              {colleagues.filter((c) => c.id !== user.id).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <SubmitButton className="btn">{t("afwezig.opslaan")}</SubmitButton>
        </form>
        {away.awayUntil && (
          <form action={clearAwayAction}>
            <SubmitButton className="btn ghost small">{t("afwezig.terug")}</SubmitButton>
          </form>
        )}
      </section>

      <section className="section" aria-labelledby="agenda">
        <h2 id="agenda">{t("agenda.titel")}</h2>
        <p className="muted settings-note">{t("agenda.uitleg")}</p>
        {feed ? (
          <div className="agenda-feed">
            <CopyField value={feed.url} label={t("agenda.titel")} />
            <p className="muted settings-note">
              {t("agenda.hoe")} {t("agenda.geheim")}
              {feed.lastUsedAt && <> {t("agenda.laatst", { wanneer: feed.lastUsedAt.toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "medium", timeStyle: "short" }) })}</>}
            </p>
            <div className="agenda-feed-actions">
              <form action={resetCalendarFeedAction}>
                <ConfirmSubmit className="btn ghost small" confirm={t("agenda.opnieuwVraag")}>{t("agenda.opnieuw")}</ConfirmSubmit>
              </form>
              <form action={removeCalendarFeedAction}>
                <SubmitButton className="btn ghost small">{t("agenda.uit")}</SubmitButton>
              </form>
            </div>
          </div>
        ) : (
          <form action={resetCalendarFeedAction}>
            <SubmitButton className="btn">{t("agenda.maken")}</SubmitButton>
          </form>
        )}
      </section>

      <section className="section" aria-labelledby="woorden">
        <h2 id="woorden">Woorden in Homebase</h2>
        <p className="muted settings-note">Overal dezelfde woorden, zodat iedereen hetzelfde bedoelt.</p>
        <dl className="glossary">
          {WOORDENLIJST.map((w) => (
            <div key={w.woord}>
              <dt>{w.woord}</dt>
              <dd>{w.betekenis}</dd>
            </div>
          ))}
        </dl>
      </section>
    </article>
  );
}
