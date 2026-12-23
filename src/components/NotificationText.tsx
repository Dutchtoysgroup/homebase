import { Fragment, type ReactNode } from "react";
import { Archive, AlarmClock, AtSign, Crown, MessageSquare, Pencil, Share2, UserPlus, UsersRound, Zap } from "lucide-react";
import type { NotificationItem } from "@/lib/notifications";
import { excerpt, gedeeldeLijstVan, reminderSentence, SHARE_LEVELS as LEVELS, teamVerzoekUitslag, teamVerzoekZin } from "@/lib/notification-text";
import { t, type TekstKey } from "@/lib/teksten";

/** Een melding als zin met opmaak en icoon, voor het belletje en de inbox (de desktop-apps: notification-text.ts). */

export function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return t("melding.geleden.zojuist");
  if (s < 3600) return t("melding.geleden.min", { n: Math.floor(s / 60) });
  if (s < 86_400) return t("melding.geleden.uur", { n: Math.floor(s / 3600) });
  if (s < 172_800) return t("melding.geleden.gisteren");
  return new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });
}

function quote(n: NotificationItem) {
  const e = excerpt(n);
  return e ? <span className="muted">: “{e}”</span> : null;
}

/** Een zin uit teksten.ts met opmaak op de plekken tussen accolades ("{wie} zette je bij {pagina}"). */
function zin(key: TekstKey, delen: Record<string, ReactNode>) {
  return t(key).split(/(\{\w+\})/).map((stuk, i) => {
    const naam = /^\{(\w+)\}$/.exec(stuk)?.[1];
    return <Fragment key={i}>{naam && naam in delen ? delen[naam] : stuk}</Fragment>;
  });
}

const recht = (n: NotificationItem) => (n.details?.level ? ` (${LEVELS[String(n.details.level)] ?? n.details.level})` : "");

export function describe(n: NotificationItem) {
  const wie = n.actorName ?? t("melding.iemand");
  const pagina = n.pageTitle ? <b>{n.pageTitle}</b> : t("melding.onbekendePagina");
  switch (n.kind) {
    case "mention":
      return { icon: AtSign, text: <>{zin(n.details?.comment ? "melding.genoemdBijUpdate" : "melding.genoemd", { wie, wat: n.details?.team ? <b>@{String(n.details.team)}</b> : t("melding.je"), pagina })}{quote(n)}</> };
    case "change":
      return { icon: Pencil, text: <>{zin("melding.wijzigde", { wie, pagina })}{Array.isArray(n.details?.fields) ? <span className="muted">: {(n.details.fields as string[]).join(", ")}</span> : null}</> };
    case "reminder": {
      // Dezelfde zin als in de desktop-apps, push en mail (IB-12): een zelfgezette herinnering is geen deadline.
      const r = reminderSentence(n);
      return { icon: AlarmClock, text: <>{r.voor}{pagina}{r.na}{r.extra ? ` (${r.extra})` : ""}</> };
    }
    case "comment":
      return { icon: MessageSquare, text: <>{zin(n.details?.reply ? "melding.antwoord" : "melding.update", { wie, pagina })}{quote(n)}</> };
    case "share": {
      const lijst = gedeeldeLijstVan(n);
      return { icon: Share2, text: <>{lijst ? zin("lijstDelen.melding", { wie, lijst: <b>{lijst.naam}</b> }) : zin("melding.gedeeld", { wie, pagina })}{recht(n)}</> };
    }
    case "space":
      return { icon: UsersRound, text: <>{zin("melding.ruimte", { wie, ruimte: <b>{n.spaceName ?? t("melding.ruimteZonderNaam")}</b> })}</> };
    case "teamRequest": {
      const uitslag = teamVerzoekUitslag(n);
      return { icon: UsersRound, text: <>{teamVerzoekZin(n)}{uitslag ? <span className="muted">. {uitslag}</span> : null}</> };
    }
    case "assigned":
      return { icon: UserPlus, text: <>{zin("melding.toegewezen", { wie, pagina })}</> };
    case "automation":
      return { icon: Zap, text: <>{n.details?.message ? String(n.details.message) : zin("melding.automatisering", { pagina })}</> };
    case "boardOwner":
      return { icon: Crown, text: <>{zin("melding.eigenaar", { wie, pagina })}</> };
    case "staleBoard":
      return { icon: Archive, text: <>{zin("melding.stilBord", { pagina, dagen: String(n.details?.days ?? 90) })}</> };
  }
}
