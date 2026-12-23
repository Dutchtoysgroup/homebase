import { commando, metToets as registerMetToets, toonToets } from "@/lib/commandos";
import { t, type TekstKey } from "@/lib/teksten";
import { opMac } from "@/components/Toetsen";

/**
 * De toetsen van Inbox naar nul (de toetsafspraak in docs/ux-visie.md 3.2), op het commandoregister
 * (src/lib/commandos.ts, batch 4S): elke actie wijst naar een commando, en de toetsen en de naam komen daarvandaan.
 * Wat alleen hier bestaat (uitklappen, inklappen, eerste, laatste) staat in het register met scope `inbox`. Een
 * eigen `label` alleen waar de Inbox meer zegt dan het register ("Afhandelen (alle meldingen van het item)").
 *
 * De handler zit in InboxNul.tsx; letters werken nooit in een tekstveld.
 */
export type InboxActie = "volgende" | "vorige" | "afhandelen" | "later" | "mijnDag" | "antwoorden" | "openen" | "uitklappen" | "inklappen" | "eerste" | "laatste" | "ongedaan" | "hulp" | "zoeken";

const ACTIES: { actie: InboxActie; commando: string; label?: TekstKey }[] = [
  { actie: "volgende", commando: "lijst.volgende" },
  { actie: "vorige", commando: "lijst.vorige" },
  { actie: "afhandelen", commando: "lijst.afhandelen", label: "inboxNul.toets.afhandelen" },
  { actie: "later", commando: "lijst.later", label: "inboxNul.toets.later" },
  { actie: "mijnDag", commando: "lijst.mijnDag", label: "inboxNul.toets.mijnDag" },
  { actie: "antwoorden", commando: "lijst.antwoorden", label: "inboxNul.toets.antwoorden" },
  { actie: "openen", commando: "lijst.openen", label: "inboxNul.toets.openen" },
  { actie: "uitklappen", commando: "inbox.uitklappen" },
  { actie: "inklappen", commando: "inbox.inklappen" },
  { actie: "eerste", commando: "inbox.eerste" },
  { actie: "laatste", commando: "inbox.laatste" },
  { actie: "zoeken", commando: "lijst.zoeken", label: "inboxNul.toets.zoeken" },
  { actie: "ongedaan", commando: "bewerk.ongedaan" },
  { actie: "hulp", commando: "hulp.toetsen", label: "inboxNul.toets.hulp" },
];

/** Per actie: het commando, de toetsen in de notatie van het register ("j", "arrowdown", "mod+z") en de naam. */
export const INBOX_TOETSEN: { actie: InboxActie; commando: string; toetsen: string[]; label: TekstKey }[] = ACTIES.map((a) => {
  const c = commando(a.commando);
  if (!c?.toetsen?.length) throw new Error(`Inbox naar nul: commando ${a.commando} ontbreekt in het register`);
  return { actie: a.actie, commando: a.commando, toetsen: c.toetsen, label: a.label ?? c.label };
});

/** De toetsen om te tonen, als losse knopjes: ["J", "↓"], of ["⌘", "Z"] op een Mac. */
export function toonActie(d: { toetsen: string[] }, mac: boolean): string[] {
  return d.toetsen.flatMap((k) => toonToets(k, mac));
}

/** Welke actie hoort bij deze toetsaanslag? Alleen Ctrl/Cmd+Z mag met een modifier. */
export function actieVoor(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): InboxActie | null {
  if (e.altKey) return null;
  if (e.ctrlKey || e.metaKey) return !e.shiftKey && e.key.toLowerCase() === "z" ? "ongedaan" : null;
  const key = e.key.toLowerCase();
  for (const d of INBOX_TOETSEN) if (d.toetsen.includes(key)) return d.actie;
  return null;
}

/** "Afhandelen (Spatie)" voor de tooltip: de eerste toets uit het register. */
export function metToets(label: string, actie: InboxActie): string {
  const d = INBOX_TOETSEN.find((x) => x.actie === actie);
  return d ? registerMetToets(label, d.commando, opMac()) : label;
}

export const toetsLabel = (actie: InboxActie) => t(INBOX_TOETSEN.find((x) => x.actie === actie)!.label);
