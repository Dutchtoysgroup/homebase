import type { NotificationItem } from "./notifications";

/**
 * Meldingen als gewone tekst en een adres, voor de desktop-apps (systeemmeldingen en het menubalk-icoon). Het
 * belletje in de web-app toont dezelfde zinnen met opmaak (src/components/NotificationBell.tsx).
 */
export const SHARE_LEVELS: Record<string, string> = { read: "lezen", comment: "reageren", edit: "bewerken", full: "volledige toegang" };

export function notificationHref(n: Pick<NotificationItem, "kind" | "pageId" | "spaceId"> & { details?: NotificationItem["details"]; itemOf?: string | null }): string | null {
  // Herinnering op een notitie of taak: openen op het scherm Notities & taken.
  if (n.pageId && n.details?.note === true) return `/notities?notitie=${n.pageId}`;
  // Herinnering op een item van een bord: het bord, met het item in het paneel.
  if (n.pageId && n.kind === "reminder" && typeof n.details?.database === "string") return `/p/${n.details.database}?item=${n.pageId}`;
  // Een item: het bord (of de database), met het item in het paneel (4.5).
  if (n.pageId && n.itemOf) return `/p/${n.itemOf}?item=${n.pageId}`;
  if (n.pageId) return typeof n.details?.commentId === "string" ? `/p/${n.pageId}#reactie-${n.details.commentId}` : `/p/${n.pageId}`;
  if (n.kind === "space" && n.spaceId) return `/ruimte/${n.spaceId}`;
  return null;
}

/** Het begin van de reactie, als de melding er een heeft. */
export function excerpt(n: Pick<NotificationItem, "details">): string | null {
  return typeof n.details?.excerpt === "string" && n.details.excerpt ? n.details.excerpt : null;
}

export function notificationText(n: NotificationItem): { title: string; body: string } {
  const who = n.actorName ?? "Iemand";
  const page = n.pageTitle ?? "een pagina waar je niet (meer) bij kunt";
  switch (n.kind) {
    case "mention":
      return n.details?.comment
        ? { title: `${who} noemde ${n.details?.team ? `@${String(n.details.team)}` : "je"} in een update`, body: excerpt(n) ? `${page}: ${excerpt(n)}` : `In ${page}` }
        : { title: `${who} noemde je`, body: `In ${page}` };
    case "change":
      return { title: `${who} wijzigde ${page}`, body: Array.isArray(n.details?.fields) ? (n.details.fields as string[]).join(", ") : page };
    case "reminder":
      if (n.details?.when === "set") return { title: "Herinnering", body: `${page}${n.details?.due ? ` · deadline ${String(n.details.due).slice(0, 10)}` : ""}` };
      return { title: n.details?.when === "today" ? "Deadline vandaag" : "Deadline morgen", body: `${page}${n.details?.time ? ` om ${String(n.details.time)}` : ""}` };
    case "comment":
      return { title: n.details?.reply ? `${who} antwoordde in ${page}` : `${who} schreef een update bij ${page}`, body: excerpt(n) ?? page };
    case "share": {
      const level = n.details?.level ? SHARE_LEVELS[String(n.details.level)] ?? String(n.details.level) : null;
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
    case "reminder":
      if (n.details?.when === "set") return `Herinnering: ${page}`;
      return `${n.details?.when === "today" ? "Vandaag" : "Morgen"} deadline: ${page}`;
    case "comment":
      return n.details?.reply ? `${who} antwoordde in ${page}` : `${who} schreef een update bij ${page}`;
    case "share":
      return `${who} deelde ${page} met je`;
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
    default:
      return "Nieuwe melding";
  }
}
