"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutTemplate, Trash2 } from "lucide-react";
import { createFromTemplateAction, deleteTemplateAction } from "@/app/actions";
import type { DbSchema, Props } from "@/lib/db-model";
import { showToast } from "@/components/Toast";
import { Popover } from "./Popover";

/**
 * "Uit sjabloon": een nieuwe rij met de velden en tekst van een sjabloon, en daarna meteen open. Een sjabloon maak je
 * op de pagina van een rij met "Als sjabloon bewaren".
 */
export function TemplateMenu({
  databaseId,
  schema,
  canEdit,
  schemaEditable,
  extra = {},
  onChanged,
}: {
  databaseId: string;
  schema: DbSchema;
  canEdit: boolean;
  schemaEditable: boolean;
  /** Waarden voor de nieuwe rij (een bord geeft de eerste groep mee). */
  extra?: Props;
  onChanged: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const templates = schema.templates ?? [];
  if (!canEdit) return null;
  return (
    <Popover label="Nieuw uit sjabloon" trigger={<><LayoutTemplate aria-hidden /> Sjablonen{templates.length ? ` (${templates.length})` : ""}</>} triggerClassName="btn ghost small" width={280}>
      {(close) => (
        <div className="menu">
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
              </button>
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
        </div>
      )}
    </Popover>
  );
}
