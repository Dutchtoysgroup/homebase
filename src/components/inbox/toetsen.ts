import { t, type TekstKey } from "@/lib/teksten";

/**
 * De toetsen van Inbox naar nul (de toetsafspraak in docs/ux-visie.md 3.2). Eén lijst voor de handler, het overzicht
 * onder ? en de tooltips, zodat hij later zo in het commandoregister kan. Letters werken nooit in een tekstveld.
 */
export type InboxActie = "volgende" | "vorige" | "afhandelen" | "later" | "antwoorden" | "openen" | "uitklappen" | "inklappen" | "eerste" | "laatste" | "ongedaan" | "hulp" | "zoeken";

export const INBOX_TOETSEN: { actie: InboxActie; toetsen: string[]; toon: string[]; label: TekstKey }[] = [
  { actie: "volgende", toetsen: ["j", "ArrowDown"], toon: ["J", "↓"], label: "inboxNul.toets.volgende" },
  { actie: "vorige", toetsen: ["k", "ArrowUp"], toon: ["K", "↑"], label: "inboxNul.toets.vorige" },
  { actie: "afhandelen", toetsen: ["e", " "], toon: ["E", "Spatie"], label: "inboxNul.toets.afhandelen" },
  { actie: "later", toetsen: ["l", "h"], toon: ["L", "H"], label: "inboxNul.toets.later" },
  { actie: "antwoorden", toetsen: ["r"], toon: ["R"], label: "inboxNul.toets.antwoorden" },
  { actie: "openen", toetsen: ["Enter"], toon: ["Enter"], label: "inboxNul.toets.openen" },
  { actie: "uitklappen", toetsen: ["ArrowRight"], toon: ["→"], label: "inboxNul.toets.uitklappen" },
  { actie: "inklappen", toetsen: ["ArrowLeft"], toon: ["←"], label: "inboxNul.toets.inklappen" },
  { actie: "eerste", toetsen: ["Home"], toon: ["Home"], label: "inboxNul.toets.eerste" },
  { actie: "laatste", toetsen: ["End"], toon: ["End"], label: "inboxNul.toets.laatste" },
  { actie: "zoeken", toetsen: ["/"], toon: ["/"], label: "inboxNul.toets.zoeken" },
  { actie: "ongedaan", toetsen: ["mod+z"], toon: ["Ctrl", "Z"], label: "inboxNul.toets.ongedaan" },
  { actie: "hulp", toetsen: ["?"], toon: ["?"], label: "inboxNul.toets.hulp" },
];

/** Welke actie hoort bij deze toetsaanslag? Alleen Ctrl/Cmd+Z mag met een modifier. */
export function actieVoor(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): InboxActie | null {
  if (e.altKey) return null;
  if (e.ctrlKey || e.metaKey) return !e.shiftKey && e.key.toLowerCase() === "z" ? "ongedaan" : null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  for (const d of INBOX_TOETSEN) if (d.toetsen.includes(key) || (e.key === "?" && d.actie === "hulp")) return d.actie;
  return null;
}

/** "Afhandelen (E)" voor de tooltip. */
export function metToets(label: string, actie: InboxActie): string {
  const d = INBOX_TOETSEN.find((x) => x.actie === actie);
  return d ? `${label} (${d.toon[0]})` : label;
}

export const toetsLabel = (actie: InboxActie) => t(INBOX_TOETSEN.find((x) => x.actie === actie)!.label);
