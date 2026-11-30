"use client";

import { useState } from "react";
import { LayoutTemplate } from "lucide-react";
import { saveRowAsTemplateAction } from "@/app/actions";
import { showToast } from "./Toast";

/** Op de pagina van een rij: deze rij (velden en tekst) bewaren als sjabloon voor nieuwe rijen. */
export function SaveAsTemplate({ rowId, title }: { rowId: string; title: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn ghost small"
      disabled={busy}
      onClick={async () => {
        const name = prompt("Naam van het sjabloon", title || "Sjabloon");
        if (name === null) return;
        setBusy(true);
        const r = await saveRowAsTemplateAction(rowId, name);
        setBusy(false);
        showToast(r.ok ? `Sjabloon "${r.template.name}" bewaard. Je vindt het bij Sjablonen boven de database.` : r.error, { error: !r.ok });
      }}
    >
      <LayoutTemplate aria-hidden /> Als sjabloon bewaren
    </button>
  );
}
