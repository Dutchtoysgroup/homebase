"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutTemplate, Pencil, Star, Trash2 } from "lucide-react";
import { createFromTemplateAction, deleteTemplateAction, updateTemplateAction } from "@/app/actions";
import type { DbSchema, Props } from "@/lib/db-model";
import { showToast } from "@/components/Toast";
import { Popover } from "./Popover";

/**
 * "Uit sjabloon": een nieuwe rij met de velden en tekst van een sjabloon, en daarna meteen open. Een sjabloon maak je
 * op de pagina van een rij met "Als sjabloon bewaren". Het standaardsjabloon (ster) gebruikt de app voor elke nieuwe rij.
 */
export function TemplateMenu({
  databaseId,
  schema,
  canEdit,
  schemaEditable,
  extra = {},
  onChanged,
  inline = false,
}: {
  databaseId: string;
  schema: DbSchema;
  canEdit: boolean;
  schemaEditable: boolean;
  /** Waarden voor de nieuwe rij (een bord geeft de eerste groep mee). */
  extra?: Props;
  onChanged: () => void;
  /** Zonder eigen knop: de sjablonen staan direct in een menu dat al open is (het pijltje bij Nieuw item). */
  inline?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const templates = schema.templates ?? [];
  if (!canEdit) return null;
  const body = (close: () => void) => (
        <>
          {templates.length === 0 && (
            <p className="muted pop-note" style={{ margin: 6 }}>
              Nog geen sjablonen. Open een rij en kies onderaan <b>Als sjabloon bewaren</b>: zijn velden en tekst worden dan het begin van elke nieuwe rij.
            </p>
          )}
          {templates.map((t) => (
            <div key={t.id} className="tpl-row">
              <button
                type="button"
                className="menu-item"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const r = await createFromTemplateAction(databaseId, t.id, extra);
                  setBusy(false);
                  if (!r.ok) return showToast(r.error, { error: true });
                  close();
                  router.push(`/p/${r.id}`);
                }}
              >
                <LayoutTemplate aria-hidden /> {t.name}
                {t.default && <span className="muted"> · standaard</span>}
              </button>
              {schemaEditable && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-pressed={Boolean(t.default)}
                  aria-label={t.default ? `${t.name} is het standaardsjabloon; klik om dat uit te zetten` : `${t.name} als standaardsjabloon gebruiken`}
                  title={t.default ? "Standaardsjabloon (klik om uit te zetten)" : "Gebruik dit sjabloon voor elke nieuwe rij"}
                  onClick={async () => {
                    const r = await updateTemplateAction(databaseId, t.id, { isDefault: !t.default });
                    if (!r.ok) return showToast(r.error, { error: true });
                    showToast(t.default ? "Geen standaardsjabloon meer." : `Nieuwe rijen beginnen nu met "${t.name}".`);
                    onChanged();
                  }}
                >
                  <Star aria-hidden fill={t.default ? "currentColor" : "none"} />
                </button>
              )}
              {schemaEditable && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Sjabloon ${t.name} hernoemen`}
                  title="Naam en titel voor nieuwe rijen"
                  onClick={async () => {
                    const name = prompt("Naam van het sjabloon", t.name);
                    if (name === null) return;
                    const title = prompt("Naam die nieuwe rijen krijgen ({datum} wordt de datum van vandaag)", t.title ?? "");
                    if (title === null) return;
                    const r = await updateTemplateAction(databaseId, t.id, { name, title });
                    if (!r.ok) return showToast(r.error, { error: true });
                    onChanged();
                  }}
                >
                  <Pencil aria-hidden />
                </button>
              )}
              {schemaEditable && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Sjabloon ${t.name} verwijderen`}
                  onClick={async () => {
                    if (!confirm(`Sjabloon "${t.name}" verwijderen? Rijen die ervan gemaakt zijn, blijven staan.`)) return;
                    const r = await deleteTemplateAction(databaseId, t.id);
                    if (!r.ok) return showToast(r.error, { error: true });
                    onChanged();
                  }}
                >
                  <Trash2 aria-hidden />
                </button>
              )}
            </div>
          ))}
        </>
  );
  if (inline)
    return (
      <>
        <p className="menu-heading">Sjablonen</p>
        {body(() => {})}
      </>
    );
  return (
    <Popover label="Nieuw uit sjabloon" trigger={<><LayoutTemplate aria-hidden /> Sjablonen{templates.length ? ` (${templates.length})` : ""}</>} triggerClassName="btn ghost small" width={280}>
      {(close) => <div className="menu">{body(close)}</div>}
    </Popover>
  );
}
