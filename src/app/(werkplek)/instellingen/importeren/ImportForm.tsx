"use client";

import { useActionState } from "react";
import { ExternalLink } from "lucide-react";
import { startImportAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

/**
 * Formulier voor de Notion-import, met de stappen erbij (issue #6: de stappen stonden alleen in een bestand in de
 * code, en een fout gaf een kale foutpagina). Fouten verschijnen nu gewoon onder het formulier.
 */
export function ImportForm({ targets }: { targets: { id: string; label: string }[] }) {
  const [state, action] = useActionState(startImportAction, null);
  return (
    <>
      <ol className="import-steps panel-card">
        <li>
          <strong>Maak in Notion een integratie</strong> (eenmalig).{" "}
          <a href="https://www.notion.so/profile/integrations" target="_blank" rel="noopener noreferrer">
            Open Notion-integraties <ExternalLink className="inline-icon" aria-hidden />
          </a>
          <br />
          Kies <em>New integration</em>, naam <em>Homebase import</em>, de workspace van EXIT, type <em>Internal</em>. Zet bij
          Capabilities alleen <em>Read content</em> aan, plus <em>Read user information including email addresses</em>. Sla op
          en kopieer het <em>Internal Integration Secret</em>: dat is het token.
        </li>
        <li>
          <strong>Deel de pagina met de integratie.</strong> Open de pagina in Notion → <em>•••</em> rechtsboven →{" "}
          <em>Connections</em> → kies <em>Homebase import</em>. Alles eronder komt dan mee.
        </li>
        <li>
          <strong>Plak hieronder de link en het token</strong> en start. Homebase controleert eerst of alles klopt.
        </li>
      </ol>

      <form action={action} className="import-form panel-card">
        <label>
          Link naar de Notion-pagina
          <input key={`s-${state?.source ?? ""}-${state?.error ?? ""}`} defaultValue={state?.source ?? ""} autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" type="text" name="source" id="import-source" required placeholder="https://www.notion.so/Liv-Stage-Workspace-3bb8…" />
          <span className="muted hint">In Notion: ••• → Link kopiëren.</span>
        </label>
        <label>
          Token van de Notion-integratie
          <input data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" type="password" name="token" id="import-token" required autoComplete="off" placeholder="ntn_… of secret_…" />
          <span className="muted hint">Wordt alleen voor deze import gebruikt en nergens opgeslagen.</span>
        </label>
        <label>
          Waar moet het komen?
          <select key={`t-${state?.target ?? ""}-${state?.error ?? ""}`} defaultValue={state?.target} name="targetSpaceId" id="import-target" required>
            {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <span className="muted hint">
            Alleen je eigen privé-ruimte of een teamruimte waar je mag bewerken. Is het voor iemand anders, importeer dan in een
            teamruimte met die persoon, of laat het diegene zelf verplaatsen.
          </span>
        </label>
        {state?.error && <p className="db-error" role="alert">{state.error}</p>}
        <SubmitButton className="btn primary">Import starten</SubmitButton>
      </form>
    </>
  );
}
