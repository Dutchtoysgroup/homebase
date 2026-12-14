import type { UpdateState } from "./desktop-client";
import { t } from "./teksten";

/**
 * Wat er bij het versienummer in Instellingen staat over updates van de app (#46). Downloaden en klaarstaan zie je
 * altijd; "nieuwste versie" en een fout alleen als je net zelf controleerde, want een uitkomst van de automatische
 * controle kan uren oud zijn.
 */
export function updateStatusText(state: UpdateState | null, checked: boolean): string | null {
  switch (state?.status) {
    case "ready":
      return t("versie.klaar", { versie: state.version ?? "" });
    case "available":
    case "downloading":
      return t("versie.downloaden", { versie: state.version ?? "", procent: state.percent ?? 0 });
    case "none":
      return checked ? t("versie.nieuwste") : null;
    case "error":
      return checked ? t("versie.mislukt") : null;
    default:
      return null;
  }
}
