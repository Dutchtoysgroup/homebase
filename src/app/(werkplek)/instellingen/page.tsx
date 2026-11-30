import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { saveSettings } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { SettingsHeader } from "@/components/SettingsHeader";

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
        <div>
          <SubmitButton className="btn primary">Opslaan</SubmitButton>
        </div>
      </form>
    </article>
  );
}
