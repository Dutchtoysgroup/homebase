"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LayoutDashboard } from "lucide-react";
import { setDashboardAction } from "@/app/actions";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";

/**
 * Een pagina die borden verbindt (kalender, werkblok, grafiek of bord erop) als dashboard bij Borden zetten, of daar
 * weer weghalen. De pagina zelf verandert niet; alleen waar hij staat (Borden en de bordenlijst in de zijbalk).
 */
export function DashboardToggle({ pageId, initial }: { pageId: string; initial: boolean }) {
  const [on, setOn] = useOptimistic(initial);
  const [, start] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      className={"btn ghost dashboard-toggle" + (on ? " active" : "")}
      aria-pressed={on}
      title={on ? t("dashboard.knopAanUitleg") : t("dashboard.knopUitleg")}
      onClick={() =>
        start(async () => {
          const next = !on;
          setOn(next);
          const r = await setDashboardAction(pageId, next);
          if (!r.ok) {
            showToast(r.error, { error: true });
            return;
          }
          showToast(next ? t("dashboard.aan") : t("dashboard.uit"), next ? { href: "/borden", linkText: t("dashboard.naarBorden"), success: true } : {});
          router.refresh();
        })
      }
    >
      <LayoutDashboard aria-hidden />
      <span className="btn-label"> {on ? t("dashboard.knop") : t("dashboard.knopUit")}</span>
    </button>
  );
}
