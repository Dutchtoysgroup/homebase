import type { NotificationItem } from "./notifications";
import { t } from "./teksten";

/**
 * Meldingen als gewone tekst en een adres, voor de desktop-apps (systeemmeldingen en het menubalk-icoon). Het
 * belletje in de web-app toont dezelfde zinnen met opmaak (src/components/NotificationBell.tsx).
 */
export const SHARE_LEVELS: Record<string, string> = { read: "lezen", comment: "reageren", edit: "bewerken", full: "volledige toegang" };

/** Een hele notitielijst die met je gedeeld is (geen pagina, dus zonder pageId): de naam en waar hij opent. */
export const gedeeldeLijstVan = (n: Pick<NotificationItem, "details">) =>
  typeof n.details?.lijst === "string" && typeof n.details.lijstKey === "string" ? { naam: n.details.lijst || t("item.naamloos"), href: `/notities?lijst=${encodeURIComponent(n.details.lijstKey)}` } : null;

export function notificationHref(n: Pick<NotificationItem, "kind" | "pageId" | "spaceId"> & { details?: NotificationItem["details"]; itemOf?: string | null }): string | null {
  // Herinnering op een notitie of taak: openen op het scherm Notities & taken.
  if (n.pageId && n.details?.note === true) return `/notities?notitie=${n.pageId}`;
  // Herinnering op een item van een bord: het bord, met het item in het paneel.
  if (n.pageId && n.kind === "reminder" && typeof n.details?.database === "string") return `/p/${n.details.database}?item=${n.pageId}`;
  // Een item: het bord (of de database), met het item in het paneel (4.5).
  if (n.pageId && n.itemOf) return `/p/${n.itemOf}?item=${n.pageId}`;
  if (n.pageId) return typeof n.details?.commentId === "string" ? `/p/${n.pageId}#reactie-${n.details.commentId}` : `/p/${n.pageId}`;
  // Een verzoek voor een team: de teampagina als je daar bij kunt (teamlead). Een beheerder beslist in de Inbox.
  if (n.kind === "teamRequest") return n.details?.lid === true && n.spaceId ? `/ruimte/${n.spaceId}` : n.details?.antwoord ? "/mijn-werk" : "/inbox";
  if (n.kind === "share" && !n.pageId) return gedeeldeLijstVan({ details: n.details ?? null })?.href ?? null;
  if (n.kind === "space" && n.spaceId) return `/ruimte/${n.spaceId}`;
  return null;
}

/** Het begin van de reactie, als de melding er een heeft. */
export function excerpt(n: Pick<NotificationItem, "details">): string | null {
  return typeof n.details?.excerpt === "string" && n.details.excerpt ? n.details.excerpt : null;
}

/**
 * Herinneringen (IB-12): een zelfgezette herinnering ("set"), of de deadline van vandaag of morgen. Eén bron voor het
 * belletje, de Inbox, de desktop-apps, push en mail, zodat een zelfgezette herinnering nergens "Morgen is de
 * deadline" heet.
 */
export type ReminderKind = "zelf" | "vandaag" | "morgen";

export function reminderKind(details: NotificationItem["details"]): ReminderKind {
  if (details?.when === "set") return "zelf";
  return details?.when === "today" ? "vandaag" : "morgen";
}

/** "20 dec" uit "2026-12-20" (of een tijdstip): de deadline bij een zelfgezette herinnering. */
function dueLabel(due: unknown): string | null {
  if (typeof due !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(due)) return null;
  return new Date(`${due.slice(0, 10)}T12:00:00Z`).toLocaleDateString("nl-NL", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Wat na de paginatitel komt: de deadline (zelfgezet, "deadline 20 dec") of het tijdstip ("09:00"), of niets. */
function reminderExtra(details: NotificationItem["details"]): string | null {
  if (reminderKind(details) === "zelf") {
    const due = dueLabel(details?.due);
    return due ? t("melding.herinnering.deadline", { datum: due }) : null;
  }
  return details?.time ? String(details.time) : null;
}

/**
 * De zin bij een herinnering in stukken rond de paginatitel, zodat het belletje en de Inbox die vet kunnen zetten.
 * `extra` is de deadline of het tijdstip, om tussen haakjes achter de zin te zetten.
 */
export function reminderSentence(n: Pick<NotificationItem, "details">): { voor: string; na: string; extra: string | null } {
  const kind = reminderKind(n.details);
  const zin = t(kind === "zelf" ? "melding.herinnering.zelf" : kind === "vandaag" ? "melding.herinnering.vandaag" : "melding.herinnering.morgen");
  const [voor, na = ""] = zin.split("{pagina}");
  return { voor, na, extra: reminderExtra(n.details) };
}

/** "Sanne wil bij Marketing horen", of voor wie het vroeg: "Nikki heeft je verzoek voor Marketing afgewezen". */
export function teamVerzoekZin(n: Pick<NotificationItem, "actorName" | "spaceName" | "details">): string {
  return t(n.details?.antwoord ? "teamVerzoek.meldingAfgewezen" : "teamVerzoek.melding", { naam: n.actorName ?? "Iemand", team: n.spaceName ?? "een team" });
}

/** Hoe het verzoek afliep, of null zolang er nog iemand over moet beslissen. */
export function teamVerzoekUitslag(n: Pick<NotificationItem, "details">): string | null {
  const door = typeof n.details?.doorNaam === "string" ? n.details.doorNaam : "";
  if (n.details?.antwoord) return t("teamVerzoek.vraagTeamlead");
  if (n.details?.status === "ingetrokken") return t("teamVerzoek.uitslagIngetrokken");
  if (n.details?.status === "goedgekeurd") return t("teamVerzoek.isGoedgekeurd", { door });
  if (n.details?.status === "afgewezen") return t("teamVerzoek.isAfgewezen", { door });
  return null;
}

export function notificationText(n: NotificationItem): { title: string; body: string } {
  const who = n.actorName ?? "Iemand";
  const page = n.pageTitle ?? "een pagina waar je niet (meer) bij kunt";
  switch (n.kind) {
    case "mention":
      return n.details?.comment
        ? { title: `${who} noemde ${n.details?.team ? `@${String(n.details.team)}` : "je"} in een update`, body: excerpt(n) ? `${page}: ${excerpt(n)}` : `In ${page}` }
        : { title: `${who} noemde ${n.details?.team ? `@${String(n.details.team)}` : "je"}`, body: `In ${page}` };
    case "change":
      return { title: `${who} wijzigde ${page}`, body: Array.isArray(n.details?.fields) ? (n.details.fields as string[]).join(", ") : page };
    case "reminder": {
      const kind = reminderKind(n.details);
      const extra = reminderExtra(n.details);
      const title = t(kind === "zelf" ? "melding.herinnering.titelZelf" : kind === "vandaag" ? "melding.herinnering.titelVandaag" : "melding.herinnering.titelMorgen");
      if (!extra) return { title, body: page };
      return { title, body: kind === "zelf" ? `${page} · ${extra}` : `${page} ${t("melding.herinnering.om", { tijd: extra })}` };
    }
    case "comment":
      return { title: n.details?.reply ? `${who} antwoordde in ${page}` : `${who} schreef een update bij ${page}`, body: excerpt(n) ?? page };
    case "share": {
      const level = n.details?.level ? SHARE_LEVELS[String(n.details.level)] ?? String(n.details.level) : null;
      const lijst = gedeeldeLijstVan(n);
      if (lijst) return { title: t("lijstDelen.melding", { wie: who, lijst: lijst.naam }), body: level ? `${lijst.naam} (${level})` : lijst.naam };
      return { title: `${who} deelde een pagina met je`, body: level ? `${page} (${level})` : page };
    }
    case "space":
      return { title: `${who} voegde je toe aan een ruimte`, body: n.spaceName ?? "Ruimte zonder naam" };
    case "assigned":
      return { title: `${who} zette je ergens bij`, body: page };
    case "automation":
      return { title: `Automatisering${n.details?.automation ? `: ${String(n.details.automation)}` : ""}`, body: n.details?.message ? String(n.details.message) : page };
    case "boardOwner":
      return { title: `${who} maakte je eigenaar van een bord`, body: page };
    case "staleBoard":
      return { title: "Bord archiveren?", body: `${page} is ${String(n.details?.days ?? 90)} dagen niet bijgewerkt` };
    case "teamRequest":
      return { title: teamVerzoekZin(n), body: teamVerzoekUitslag(n) ?? t("teamVerzoek.beslis") };
    default:
      return { title: "Nieuwe melding", body: page };
  }
}

/** Eén korte regel, voor het lijstje in de menubalk. */
export function notificationLine(n: NotificationItem): string {
  const who = n.actorName ?? "Iemand";
  const page = n.pageTitle ?? "een pagina";
  switch (n.kind) {
    case "mention":
      return `${who} noemde je in ${page}`;
    case "change":
      return `${who} wijzigde ${page}`;
    case "reminder": {
      const kind = reminderKind(n.details);
      return t(kind === "zelf" ? "melding.herinnering.zelf" : kind === "vandaag" ? "melding.herinnering.regelVandaag" : "melding.herinnering.regelMorgen", { pagina: page });
    }
    case "comment":
      return n.details?.reply ? `${who} antwoordde in ${page}` : `${who} schreef een update bij ${page}`;
    case "share": {
      const lijst = gedeeldeLijstVan(n);
      return lijst ? t("lijstDelen.melding", { wie: who, lijst: lijst.naam }) : `${who} deelde ${page} met je`;
    }
    case "space":
      return `${who} voegde je toe aan ${n.spaceName ?? "een ruimte"}`;
    case "assigned":
      return `${who} zette je bij ${page}`;
    case "automation":
      return n.details?.message ? String(n.details.message) : `Automatisering op ${page}`;
    case "boardOwner":
      return `${who} maakte je eigenaar van ${page}`;
    case "staleBoard":
      return `Archiveren? ${page} ligt stil`;
    case "teamRequest":
      return teamVerzoekZin(n);
    default:
      return "Nieuwe melding";
  }
}
