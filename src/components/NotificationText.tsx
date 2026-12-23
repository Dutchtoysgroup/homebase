import { Archive, AlarmClock, AtSign, Crown, MessageSquare, Pencil, Share2, UserPlus, UsersRound, Zap } from "lucide-react";
import type { NotificationItem } from "@/lib/notifications";
import { excerpt, gedeeldeLijstVan, reminderSentence, SHARE_LEVELS as LEVELS, teamVerzoekUitslag, teamVerzoekZin } from "@/lib/notification-text";
import { t } from "@/lib/teksten";

/** Een melding als zin met opmaak en icoon, voor het belletje en de inbox (de desktop-apps: notification-text.ts). */

export function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "zojuist";
  if (s < 3600) return `${Math.floor(s / 60)} min geleden`;
  if (s < 86_400) return `${Math.floor(s / 3600)} uur geleden`;
  if (s < 172_800) return "gisteren";
  return new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });
}

function quote(n: NotificationItem) {
  const e = excerpt(n);
  return e ? <span className="muted">: “{e}”</span> : null;
}

export function describe(n: NotificationItem) {
  const who = n.actorName ?? "Iemand";
  const page = n.pageTitle ? <b>{n.pageTitle}</b> : "een pagina waar je niet (meer) bij kunt";
  switch (n.kind) {
    case "mention":
      return { icon: AtSign, text: <>{who} noemde {n.details?.team ? <b>@{String(n.details.team)}</b> : "je"} in {n.details?.comment ? "een update bij " : ""}{page}{quote(n)}</> };
    case "change":
      return { icon: Pencil, text: <>{who} wijzigde {page}{Array.isArray(n.details?.fields) ? <span className="muted">: {(n.details.fields as string[]).join(", ")}</span> : null}</> };
    case "reminder": {
      // Dezelfde zin als in de desktop-apps, push en mail (IB-12): een zelfgezette herinnering is geen deadline.
      const r = reminderSentence(n);
      return { icon: AlarmClock, text: <>{r.voor}{page}{r.na}{r.extra ? ` (${r.extra})` : ""}</> };
    }
    case "comment":
      return { icon: MessageSquare, text: <>{who} {n.details?.reply ? "antwoordde in" : "schreef een update bij"} {page}{quote(n)}</> };
    case "share": {
      const lijst = gedeeldeLijstVan(n);
      if (lijst) {
        const [voor, na = ""] = t("lijstDelen.melding").split("{wie}")[1]!.split("{lijst}");
        return { icon: Share2, text: <>{who}{voor}<b>{lijst.naam}</b>{na}{n.details?.level ? ` (${LEVELS[String(n.details.level)] ?? n.details.level})` : ""}</> };
      }
      return { icon: Share2, text: <>{who} deelde {page} met je{n.details?.level ? ` (${LEVELS[String(n.details.level)] ?? n.details.level})` : ""}</> };
    }
    case "space":
      return { icon: UsersRound, text: <>{who} voegde je toe aan de ruimte <b>{n.spaceName ?? "zonder naam"}</b></> };
    case "teamRequest": {
      const uitslag = teamVerzoekUitslag(n);
      return { icon: UsersRound, text: <>{teamVerzoekZin(n)}{uitslag ? <span className="muted">. {uitslag}</span> : null}</> };
    }
    case "assigned":
      return { icon: UserPlus, text: <>{who} zette je bij {page}</> };
    case "automation":
      return { icon: Zap, text: <>{n.details?.message ? String(n.details.message) : <>Automatisering op {page}</>}</> };
    case "boardOwner":
      return { icon: Crown, text: <>{who} maakte je eigenaar van het bord {page}</> };
    case "staleBoard":
      return { icon: Archive, text: <>Het bord {page} is {String(n.details?.days ?? 90)} dagen niet bijgewerkt. Archiveren?</> };
  }
}

