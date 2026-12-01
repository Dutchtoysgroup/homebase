import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { saveSettings } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { SettingsHeader } from "@/components/SettingsHeader";
import { UPDATE_REMINDERS, UPDATE_REMINDER_TEXT } from "@/lib/update-reminder";
import { DIGESTS, DIGEST_TEXT } from "@/lib/digest-model";

export const metadata = { title: "Instellingen" };

export default async function SettingsPage() {
  const user = await requireUser();
  const settings = await getSettings(user);
  return (
    <article className="page page-plain">
      <SettingsHeader isAdmin={user.isAdmin}>Alleen voor jou. Ze gelden overal waar je inlogt, ook in de app.</SettingsHeader>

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

        <h2 id="meldingen">Herinneringen en mail</h2>
        <p className="muted settings-note">
          Herinneringen gelden voor de taken in Notities &amp; taken: je eigen taken en, als dat hieronder aan staat, taken van borden
          en gedeelde databases waar je bij staat. Mail gaat naar {user.email}; alles wat met mail te maken heeft staat standaard uit.
        </p>
        <label className="setting">
          <input type="checkbox" name="showAssigned" defaultChecked={settings.showAssigned} />
          <span>
            <b>Taken van borden en gedeelde databases tonen</b>
            <span className="muted">
              Wat je op een bord of in een gedeelde database is toegewezen, staat dan ook in Notities &amp; taken (Toegewezen aan mij, Vandaag,
              Volgende 7 dagen), op Overzicht en in je herinneringen. Afvinken en verzetten kan daar ook; de taak blijft op het bord.
            </span>
          </span>
        </label>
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
            <b>Herinneringen ook per mail</b>
            <span className="muted">Eén mail per ochtend met wat vandaag en morgen af moet. Alleen als er iets is.</span>
          </span>
        </label>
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

        <h2 id="updates">Updates van de app</h2>
        <p className="muted settings-note">
          Voor de Windows- en macOS-app. Nieuwe versies komen altijd op de achtergrond binnen en worden geïnstalleerd als
          je Homebase afsluit; hier kies je hoe vaak je een melding krijgt om meteen bij te werken.
        </p>
        <div className="setting-group" role="radiogroup" aria-labelledby="updates">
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
    </article>
  );
}
