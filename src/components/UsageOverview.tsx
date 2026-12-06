import { Activity, LayoutGrid, MessageSquareWarning, UserCheck } from "lucide-react";
import type { UsageWeek } from "@/lib/usage-model";
import { t } from "@/lib/teksten";

/**
 * Gebruik meten (R4) op Beheer: vier tegels voor de stand van nu, en een tabel per week met een dun balkje per
 * cijfer (één kleur, geen legenda; het getal staat er altijd naast). Deze week loopt nog en staat onderaan.
 */

interface Props {
  weeks: UsageWeek[];
  activeUsers: number;
  boards: number;
  feedback: { open: number; failed: number; resolvedLast4Weeks: number };
}

const weekLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });

type Key = "active" | "boardsUpdated" | "itemChanges" | "feedbackNew";

function Bar({ value, max, title }: { value: number; max: number; title: string }) {
  return (
    <span className="usage-cell" title={title}>
      <span className="usage-num">{value}</span>
      <span className="usage-track" aria-hidden>
        {value > 0 && <span className="usage-bar" style={{ width: `${Math.max(4, Math.round((value / Math.max(1, max)) * 100))}%` }} />}
      </span>
    </span>
  );
}

export function UsageOverview({ weeks, activeUsers, boards, feedback }: Props) {
  const now = weeks.at(-1);
  const prev = weeks.at(-2);
  const max = (k: Key) => Math.max(...weeks.map((w) => w[k]));
  const cols: { key: Key; label: string }[] = [
    { key: "active", label: t("gebruik.actief") },
    { key: "boardsUpdated", label: t("gebruik.borden") },
    { key: "itemChanges", label: t("gebruik.wijzigingen") },
    { key: "feedbackNew", label: t("gebruik.feedback") },
  ];
  const tiles = [
    { label: t("gebruik.actiefDezeWeek"), value: now?.active ?? 0, sub: t("gebruik.vanTotaal", { totaal: activeUsers }), icon: UserCheck },
    { label: t("gebruik.actiefVorigeWeek"), value: prev?.active ?? 0, sub: t("gebruik.vanTotaal", { totaal: activeUsers }), icon: Activity },
    { label: t("gebruik.bordenVorigeWeek"), value: prev?.boardsUpdated ?? 0, sub: t("gebruik.vanTotaal", { totaal: boards }), icon: LayoutGrid },
    {
      label: t("gebruik.openFeedback"),
      value: feedback.open,
      sub: [t("gebruik.opgelost", { aantal: feedback.resolvedLast4Weeks }), feedback.failed ? t("gebruik.mislukt", { aantal: feedback.failed }) : ""].filter(Boolean).join(" · "),
      icon: MessageSquareWarning,
    },
  ];
  return (
    <>
      <p className="muted">{t("gebruik.uitleg")}</p>
      <div className="stats usage-stats">
        {tiles.map(({ label, value, sub, icon: Icon }) => (
          <div className="stat" key={label}>
            <span className="stat-label"><Icon aria-hidden /> {label}</span>
            <span className="stat-value">{value}</span>
            <span className="muted small">{sub}</span>
          </div>
        ))}
      </div>
      <div className="tablewrap">
        <table className="list usage-table">
          <thead>
            <tr>
              <th>{t("gebruik.week")}</th>
              {cols.map((c) => <th key={c.key}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {weeks.map((w, i) => {
              const current = i === weeks.length - 1;
              return (
                <tr key={w.week} className={current ? "usage-current" : undefined}>
                  <td className="usage-week">
                    {weekLabel(w.week)}
                    {current && <span className="muted small">{t("gebruik.dezeWeek")}</span>}
                  </td>
                  {cols.map((c) => (
                    <td key={c.key}>
                      <Bar
                        value={w[c.key]}
                        max={max(c.key)}
                        title={c.key === "active" ? `${c.label}: ${w.active} (${t("gebruik.actiefUitleg", { app: w.activeApp, api: w.activeApi })})` : `${c.label}: ${w[c.key]}`}
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">{t("gebruik.sinds")}</p>
    </>
  );
}
