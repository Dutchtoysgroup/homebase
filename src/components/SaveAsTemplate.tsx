"use client";

import { LayoutTemplate } from "lucide-react";
import { saveRowAsTemplateAction } from "@/app/actions";
import { t } from "@/lib/teksten";
import { Popover } from "./database/Popover";
import { showToast } from "./Toast";
import { VraagVelden } from "./VraagVelden";

/** Op de pagina van een rij: deze rij (velden en tekst) bewaren als sjabloon voor nieuwe rijen. */
export function SaveAsTemplate({ rowId, title }: { rowId: string; title: string }) {
  return (
    <Popover label={t("sjabloon.bewaren")} triggerClassName="btn ghost small" width={280} trigger={<><LayoutTemplate aria-hidden /> {t("sjabloon.bewaren")}</>}>
      {(close) => (
        <VraagVelden
          velden={[{ naam: "naam", label: t("sjabloon.naam"), begin: title || t("sjabloon.standaardnaam"), max: 100 }]}
          knop={t("sjabloon.bewaar")}
          onKlaar={async ({ naam }) => {
            const r = await saveRowAsTemplateAction(rowId, naam!).catch(() => ({ ok: false as const, error: t("opslaan.nietOpgeslagen") }));
            if (!r.ok) return r.error;
            close();
            showToast(t("sjabloon.bewaard", { naam: r.template.name }));
          }}
        />
      )}
    </Popover>
  );
}
