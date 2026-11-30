import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { saveSettings } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { SettingsHeader } from "@/components/SettingsHeader";
import { UPDATE_REMINDERS, UPDATE_REMINDER_TEXT } from "@/lib/update-reminder";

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
