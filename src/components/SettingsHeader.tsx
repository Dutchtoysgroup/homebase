import { t } from "@/lib/teksten";
import type { ReactNode } from "react";
import { SettingsTabs } from "./SettingsTabs";

/** Kop van elke pagina onder Instellingen: titel, tabbladen en een korte uitleg bij het tabblad. */
export function SettingsHeader({ isAdmin, children }: { isAdmin: boolean; children?: ReactNode }) {
  return (
    <header className="page-head">
      <h1>{t("instellingen.titel")}</h1>
      <SettingsTabs isAdmin={isAdmin} />
      {children && <p className="muted">{children}</p>}
    </header>
  );
}
