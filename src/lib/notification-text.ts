import type { NotificationItem } from "./notifications";

/**
 * Meldingen als gewone tekst en een adres, voor de desktop-apps (systeemmeldingen en het menubalk-icoon). Het
 * belletje in de web-app toont dezelfde zinnen met opmaak (src/components/NotificationBell.tsx).
 */
export const SHARE_LEVELS: Record<string, string> = { read: "lezen", comment: "reageren", edit: "bewerken", full: "volledige toegang" };

export function notificationHref(n: Pick<NotificationItem, "kind" | "pageId" | "spaceId">): string | null {
  if (n.pageId) return `/p/${n.pageId}`;
  if (n.kind === "space" && n.spaceId) return `/ruimte/${n.spaceId}`;
  return null;
}

export function notificationText(n: NotificationItem): { title: string; body: string } {
  const who = n.actorName ?? "Iemand";
  const page = n.pageTitle ?? "een pagina waar je niet (meer) bij kunt";
  switch (n.kind) {
    case "mention":
      return { title: `${who} noemde je`, body: `In ${page}` };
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
    case "share":
      return `${who} deelde ${page} met je`;
    case "space":
      return `${who} voegde je toe aan ${n.spaceName ?? "een ruimte"}`;
    case "assigned":
      return `${who} zette je bij ${page}`;
    case "automation":
      return n.details?.message ? String(n.details.message) : `Automatisering op ${page}`;
    default:
      return "Nieuwe melding";
  }
}
