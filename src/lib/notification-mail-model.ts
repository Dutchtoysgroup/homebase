import { listMail } from "./digest-model";
import { t, type TekstKey } from "./teksten";
import { notificationHref, notificationText } from "./notification-text";
import type { NotificationItem, NotificationKind } from "./notifications";

/**
 * Meldingen per mail (R12): welke soorten, de standaard en de mail zelf. Pure functies, zodat ze te testen zijn.
 * Het versturen staat in src/lib/notification-mail.ts.
 *
 * Standaard (zoals Monday het bij ons had, zie het plan): @-vermeldingen, updates en antwoorden, toegewezen worden,
 * delen en automatiseringen. Wijzigingen op pagina's die je alleen volgt: uit.
 */
export const MAIL_KINDS = ["mention", "comment", "assigned", "share", "space", "automation", "change"] as const satisfies readonly NotificationKind[];
export type MailKind = (typeof MAIL_KINDS)[number];

const DEFAULT_ON: Record<MailKind, boolean> = { mention: true, comment: true, assigned: true, share: true, space: true, automation: true, change: false };

/** De naam van een soort ("Iemand noemt je met @") en het meervoud voor afmelden ("@-vermeldingen"). */
export const mailKindLabel = (k: MailKind) => t(`mailSoort.${k}` as TekstKey);
export const mailKindPlural = (k: MailKind) => t(`mailSoort.${k}.meer` as TekstKey);

export type NotificationMail = Record<MailKind, boolean>;

export const isMailKind = (v: unknown): v is MailKind => (MAIL_KINDS as readonly unknown[]).includes(v);

/**
 * Pushmeldingen (telefoon en browser) en systeemmeldingen van de desktop-app, per soort (4.5). Standaard alles aan,
 * zoals het was. In de inbox in Homebase komt altijd alles.
 */
export const PUSH_KINDS = [...MAIL_KINDS, "reminder"] as const satisfies readonly NotificationKind[];
export type PushKind = (typeof PUSH_KINDS)[number];
export type NotificationPush = Record<PushKind, boolean>;
export const isPushKind = (v: unknown): v is PushKind => (PUSH_KINDS as readonly unknown[]).includes(v);
export const pushKindLabel = (k: PushKind) => t(`mailSoort.${k}` as TekstKey);

export function parseNotificationPush(v: unknown): NotificationPush {
  const raw = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return Object.fromEntries(PUSH_KINDS.map((k) => [k, typeof raw[k] === "boolean" ? raw[k] : true])) as NotificationPush;
}

/** Mag deze melding als push of systeemmelding? Soorten zonder eigen instelling (bijvoorbeeld bordeigenaar) altijd. */
export const wantsPush = (prefs: NotificationPush, kind: string) => !isPushKind(kind) || prefs[kind];

/** Wat in de database staat (of niets) naar een volledige instelling. */
export function parseNotificationMail(v: unknown): NotificationMail {
  const raw = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return Object.fromEntries(MAIL_KINDS.map((k) => [k, typeof raw[k] === "boolean" ? raw[k] : DEFAULT_ON[k]])) as NotificationMail;
}

/** Wachttijd: zie je een melding binnen deze tijd in de app, dan komt er geen mail. */
export const SEEN_WINDOW_MS = 10 * 60_000;
/** Hoogstens één meldingenmail per persoon per kwartier. */
export const MAIL_GAP_MS = 15 * 60_000;

/** De mail: meldingen gegroepeerd per item of pagina, met een afmeldlink per soort die erin staat. */
export function notificationMail(input: { name: string; items: NotificationItem[]; appUrl: string }) {
  const groups = new Map<string, { title: string; items: { label: string; meta: string; href: string }[] }>();
  for (const n of input.items) {
    const key = n.pageId ?? (n.spaceId ? `ruimte:${n.spaceId}` : "overig");
    const title = n.pageTitle ?? n.spaceName ?? "Overig";
    const g = groups.get(key) ?? { title, items: [] };
    const text = notificationText(n);
    const href = notificationHref(n);
    g.items.push({ label: text.title, meta: text.body === title ? "" : text.body, href: href ? `${input.appUrl}${href}` : `${input.appUrl}/mijn-werk` });
    groups.set(key, g);
  }
  const n = input.items.length;
  const kinds = [...new Set(input.items.map((i) => i.kind).filter(isMailKind))];
  const firstPage = [...groups.values()][0]?.title;
  const mail = listMail({
    kicker: "Homebase · meldingen",
    title: n === 1 ? notificationText(input.items[0]).title : groups.size === 1 && firstPage ? t("meldingMail.meerBij", { n, pagina: firstPage }) : t("meldingMail.meer", { n }),
    intro: t("meldingMail.intro", { naam: input.name.split(" ")[0] }),
    sections: [...groups.values()],
    links: kinds.map((k) => ({ label: t("meldingMail.afmelden", { soort: mailKindPlural(k) }), href: `${input.appUrl}/mail/uit/${k}` })),
    footer: t("meldingMail.voet"),
    appUrl: input.appUrl,
  });
  return mail;
}
