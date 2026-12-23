/**
 * Notities zonder to-do's (Labs-flag `alleen-notities`; docs/ux-visie.md 2.5, NT-1 t/m NT-16): de indeling van het
 * scherm Notities, zonder afhankelijkheden van de server of React. De gegevens zijn dezelfde als bij Notities & taken
 * (notes-model.ts); hier staat alleen wat je ervan ziet, hoe het in groepjes staat en waar oude ingangen heen gaan.
 */
import type { Option } from "./db-model";
import { isDoorMijGedeeld, isGedeeldeLijst, listKind, type NoteItem } from "./notes-model";
import { t, type TekstKey } from "./teksten";

export const RECENT = "recent";
export const ZONDER_LIJST = "inbox";
export const GEDEELD_MET_MIJ = "shared-with-me";
export const DOOR_MIJ_GEDEELD = "shared-by-me";
const PERSOON = "person:";
export const persoonLijst = (userId: string) => PERSOON + userId;

/** Welke lijsten dit scherm kent (naast list:, folder: en label:). */
export const isNotitieLijst = (key: string) =>
  [RECENT, ZONDER_LIJST, "pinned", GEDEELD_MET_MIJ, DOOR_MIJ_GEDEELD].includes(key) || /^(list|folder|label|person|gedeeld):/.test(key);

/** Een lijst uit de URL of van het oude scherm, in de namen van dit scherm. Onbekend: Recent. */
export function notitieLijst(key: string | null | undefined): string {
  if (key === "shared") return GEDEELD_MET_MIJ;
  if (key === "none") return ZONDER_LIJST;
  return key && isNotitieLijst(key) ? key : RECENT;
}

/**
 * Wat er op dit scherm staat: je eigen notities, en alles wat een collega met je deelde. Een gedeelde to-do hoort
 * erbij, want die staat niet in jouw Mijn werk. Je eigen to-do's staan daar wel, en dus niet hier.
 */
export const staatInNotities = (i: Pick<NoteItem, "source" | "kind">) => i.source === "shared" || (i.source === "notes" && i.kind === "note");

/** Wat er in een lijst staat. `items` is al beperkt tot wat op dit scherm hoort (`staatInNotities`). */
export function notitiesIn(items: NoteItem[], key: string, folderLists: (folderId: string) => string[] = () => []): NoteItem[] {
  if (key === "pinned") return items.filter((i) => i.pinned);
  if (key === ZONDER_LIJST) return items.filter((i) => i.source === "notes" && i.listId === null);
  if (key === GEDEELD_MET_MIJ) return items.filter((i) => i.source === "shared");
  if (key === DOOR_MIJ_GEDEELD) return items.filter(isDoorMijGedeeld);
  if (key.startsWith(PERSOON)) return items.filter((i) => i.source === "shared" && i.owner?.id === key.slice(PERSOON.length));
  if (isGedeeldeLijst(key)) return items.filter((i) => i.viaLijst === key);
  if (key.startsWith("label:")) return items.filter((i) => i.labels?.includes(key.slice(6)));
  if (key.startsWith("list:")) return items.filter((i) => i.source === "notes" && i.listId === key.slice(5));
  if (key.startsWith("folder:")) {
    const lists = new Set(folderLists(key.slice(7)));
    return items.filter((i) => i.source === "notes" && i.listId !== null && lists.has(i.listId));
  }
  // Recent: notities die jij of een collega het laatst wijzigde. Een gedeelde to-do vind je bij je collega.
  return items.filter((i) => i.kind === "note");
}

/** Een regel in Recent: een notitie, of de lijst waar je het laatst in werkte. */
export type RecentRij = { soort: "notitie"; item: NoteItem } | { soort: "lijst"; key: string; item: NoteItem };

/** Zoveel regels toont Recent, tot je Alles tonen kiest. */
export const RECENT_MAX = 5;
/** Staat in de onthouden groepjes als je in Recent alles wilt zien. */
export const RECENT_ALLES = "recent-alles";
/** Idem: de kop Door mij gedeeld staat open. */
export const DOOR_MIJ_OPEN = "door-mij-open";

/**
 * Recent: de laatste notities en lijsten samen, het nieuwste bovenaan. `items` staat al op volgorde. Een lijst is zo
 * recent als de laatste notitie die erin staat, en komt direct daaronder; een lijst staat er één keer.
 */
export function recentSamen(items: NoteItem[], max = RECENT_MAX): RecentRij[] {
  const uit: RecentRij[] = [];
  const gezien = new Set<string>();
  for (const item of items) {
    if (uit.length >= max) break;
    uit.push({ soort: "notitie", item });
    const key = item.viaLijst ?? (item.source === "notes" && item.listId ? `list:${item.listId}` : null);
    if (!key || gezien.has(key) || uit.length >= max) continue;
    gezien.add(key);
    uit.push({ soort: "lijst", key, item });
  }
  return uit;
}

export interface Collega {
  id: string;
  name: string;
  /** Hoeveel er open staat (een afgevinkte to-do telt niet mee), met de pagina's en borden erbij. */
  aantal: number;
  laatst: string;
}

/**
 * Gedeeld met mij, per collega; wie het laatst iets deelde of wijzigde, staat bovenaan. Wie een lijst met je deelt waar
 * nog niets in staat, hoort er ook bij: anders vind je die lijst niet. Zo ook wie alleen een pagina of bord deelde.
 */
export function perCollega(items: NoteItem[], lijsten: { owner: { id: string; name: string } }[] = [], paginas: { owner: { id: string; name: string }; updatedAt: string }[] = []): Collega[] {
  const out = new Map<string, Collega>(lijsten.map(({ owner }) => [owner.id, { ...owner, aantal: 0, laatst: "" }]));
  for (const i of items) {
    if (i.source !== "shared" || !i.owner) continue;
    const c = out.get(i.owner.id) ?? { ...i.owner, aantal: 0, laatst: "" };
    if (!i.done) c.aantal++;
    if (i.updatedAt > c.laatst) c.laatst = i.updatedAt;
    out.set(i.owner.id, c);
  }
  for (const p of paginas) {
    const c = out.get(p.owner.id) ?? { ...p.owner, aantal: 0, laatst: "" };
    c.aantal++;
    if (p.updatedAt > c.laatst) c.laatst = p.updatedAt;
    out.set(p.owner.id, c);
  }
  return [...out.values()].sort((a, b) => b.laatst.localeCompare(a.laatst) || a.name.localeCompare(b.name));
}

/** De tellers van de zijbalk. Recent telt niet: dat is alles bij elkaar. */
export function notitieTellers(items: NoteItem[], options: Pick<Option, "id" | "folder">[]): Record<string, number> {
  const counts: Record<string, number> = {};
  const add = (key: string) => (counts[key] = (counts[key] ?? 0) + 1);
  const folderOf = new Map(options.map((o) => [o.id, o.folder]));
  for (const i of items) {
    if (i.source === "shared") {
      if (!i.done) add(GEDEELD_MET_MIJ);
      if (!i.done && i.viaLijst) add(i.viaLijst);
      continue;
    }
    if (i.pinned) add("pinned");
    if (isDoorMijGedeeld(i)) add(DOOR_MIJ_GEDEELD);
    for (const l of new Set(i.labels ?? [])) add(`label:${l}`);
    if (i.listId === null) add(ZONDER_LIJST);
    else {
      add(`list:${i.listId}`);
      const folder = folderOf.get(i.listId);
      if (folder) add(`folder:${folder}`);
    }
  }
  return counts;
}

/** Mijn lijsten: alleen notitielijsten, en mappen waar er een in staat (of die nog helemaal leeg zijn). */
export function notitieLijsten<F extends { id: string }>(options: Option[], folders: F[]): { los: Option[]; mappen: { map: F; lijsten: Option[] }[] } {
  const lijsten = options.filter((o) => listKind(o) === "note");
  return {
    los: lijsten.filter((o) => !o.folder || !folders.some((f) => f.id === o.folder)),
    mappen: folders
      .map((map) => ({ map, lijsten: lijsten.filter((o) => o.folder === map.id) }))
      .filter(({ map, lijsten: l }) => l.length > 0 || !options.some((o) => o.folder === map.id)),
  };
}

/**
 * Oude ingangen (mails, meldingen, Focus, bladwijzers): waar een link naar een to-do of takenlijst nu heen gaat, of
 * null als hij gewoon hier hoort. `lijst` is de waarde uit de URL.
 */
export function oudeLijstIngang(lijst: string | null | undefined, options: Option[]): string | null {
  if (!lijst) return null;
  if (["today", "week", "assigned", "done", "todo", "calendar"].includes(lijst)) return "/mijn-werk";
  if (!lijst.startsWith("list:")) return null;
  const option = options.find((o) => o.id === lijst.slice(5));
  return option && listKind(option) === "task" ? `/mijn-werk?lijst=${encodeURIComponent(option.id)}` : null;
}
/** Je eigen to-do opent in het itempaneel van Mijn werk. */
export const todoInMijnWerk = (id: string) => `/mijn-werk?item=${id}`;

// --- Terugvinden ------------------------------------------------------------------------------------------------

/** Een stukje tekst; `raak` is wat je zocht. */
export interface Stuk {
  t: string;
  raak: boolean;
}

/** De losse woorden van een zoekvraag, zoals de server ze ook leest (src/lib/search.ts). */
export const zoekWoorden = (q: string) => [...new Set(q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 8);

/** Alle zoekwoorden komen voor in deze tekst (los van hoofdletters). */
export function komtVoor(text: string, q: string): boolean {
  const woorden = zoekWoorden(q);
  const low = text.toLowerCase();
  return woorden.length > 0 && woorden.every((w) => low.includes(w));
}

/**
 * De server vindt ook een ander woord met dezelfde stam ("offertes" bij "offerte"). Dan zoeken we het langste begin
 * van het woord dat wel in de tekst staat, met minstens vier letters.
 */
function inTekst(low: string, woord: string): string | null {
  for (let n = woord.length; n >= Math.min(woord.length, 4); n--) if (low.includes(woord.slice(0, n))) return woord.slice(0, n);
  return null;
}

/** Een stuk tekst met de gezochte woorden gemarkeerd. */
export function markeer(text: string, q: string): Stuk[] {
  const low = text.toLowerCase();
  const delen = zoekWoorden(q).map((w) => inTekst(low, w)).filter((w): w is string => Boolean(w)).sort((a, b) => b.length - a.length);
  // Bij letters die langer worden als kleine letter kloppen de plekken niet meer: dan liever zonder markering.
  if (!delen.length || low.length !== text.length) return text ? [{ t: text, raak: false }] : [];
  const out: Stuk[] = [];
  let at = 0;
  let begin = 0;
  while (at < text.length) {
    const deel = delen.find((d) => low.startsWith(d, at));
    if (!deel) {
      at++;
      continue;
    }
    if (at > begin) out.push({ t: text.slice(begin, at), raak: false });
    out.push({ t: text.slice(at, at + deel.length), raak: true });
    at += deel.length;
    begin = at;
  }
  if (begin < text.length) out.push({ t: text.slice(begin), raak: false });
  return out;
}

/** De zin waarin het gezochte staat, uit een hele tekst; leeg als het er niet in staat (dan staat het in de titel). */
export function gevondenZin(text: string, q: string, max = 150): string {
  const plat = text.replace(/\s+/g, " ").trim();
  const low = plat.toLowerCase();
  if (low.length !== plat.length) return "";
  const heel = low.indexOf(q.trim().toLowerCase());
  const plekken = zoekWoorden(q).flatMap((w) => {
    const deel = inTekst(low, w);
    return deel ? [low.indexOf(deel)] : [];
  });
  const plek = heel >= 0 && q.trim() ? heel : plekken.length ? Math.min(...plekken) : -1;
  if (plek < 0) return "";
  // Vanaf het begin van de zin als dat dichtbij is, anders vanaf een woord ervoor.
  const ervoor = plat.slice(Math.max(0, plek - 60), plek);
  const zin = Math.max(ervoor.lastIndexOf(". "), ervoor.lastIndexOf("? "), ervoor.lastIndexOf("! "));
  let start = plek <= 60 && zin < 0 ? 0 : zin >= 0 ? plek - ervoor.length + zin + 2 : plek - ervoor.length + Math.max(0, ervoor.indexOf(" ") + 1);
  start = Math.max(0, start);
  let eind = Math.min(plat.length, start + max);
  if (eind < plat.length) {
    const spatie = plat.lastIndexOf(" ", eind);
    if (spatie > plek + 10) eind = spatie;
  }
  return (start > 0 && zin < 0 ? "…" : "") + plat.slice(start, eind) + (eind < plat.length ? "…" : "");
}

/** Hoe je filtert terwijl je zoekt. */
export interface ZoekFilter {
  label: string | null;
  collega: string | null;
}

/**
 * De resultaten: wat de browser al weet (titel en voorbeeld) plus wat de server in de hele tekst vond. Titels eerst,
 * daarna de laatst gewijzigde.
 */
export function zoekResultaten(items: NoteItem[], q: string, textOf: (i: NoteItem) => string, server: Record<string, string>, filter: ZoekFilter): NoteItem[] {
  const inTitel = new Map(items.map((i) => [i.id, komtVoor(i.title, q)]));
  return items
    .filter((i) => inTitel.get(i.id) || i.id in server || komtVoor(`${i.title} ${textOf(i)}`, q))
    .filter((i) => (!filter.label || i.labels?.includes(filter.label)) && (!filter.collega || i.owner?.id === filter.collega || i.sharedPeople?.some((p) => p.id === filter.collega)))
    .sort((a, b) => Number(inTitel.get(b.id)) - Number(inTitel.get(a.id)) || b.updatedAt.localeCompare(a.updatedAt));
}

// --- Weergave als bord --------------------------------------------------------------------------------------------

export interface Kolom {
  key: string;
  label: string;
  color?: Option["color"] | null;
  items: NoteItem[];
}

/**
 * De kolommen van een bord met notities: in één lijst per label (het eerste label van de notitie), bij Gedeeld met mij
 * per collega, en anders per lijst. Lege lijsten blijven staan, zodat je er iets heen kunt slepen.
 */
export function notitieKolommen(items: NoteItem[], key: string, options: Option[], labels: Option[]): Kolom[] {
  if (key.startsWith("list:") || key === ZONDER_LIJST) {
    const eerste = (i: NoteItem) => labels.find((l) => l.id === i.labels?.[0])?.id ?? null;
    return [
      ...labels.map((l) => ({ key: `label:${l.id}`, label: `#${l.name}`, color: l.color, items: items.filter((i) => eerste(i) === l.id) })),
      { key: "geen-label", label: t("notities2.zonderLabel"), items: items.filter((i) => eerste(i) === null) },
    ];
  }
  if (key === GEDEELD_MET_MIJ) return perCollega(items).map((c) => ({ key: persoonLijst(c.id), label: c.name, items: items.filter((i) => i.owner?.id === c.id) }));
  const lijsten = options.filter((o) => listKind(o) === "note" && (!key.startsWith("folder:") || o.folder === key.slice(7)));
  const gedeeld = items.filter((i) => i.source === "shared");
  const los = items.filter((i) => i.source === "notes" && !lijsten.some((o) => o.id === i.listId));
  return [
    ...lijsten.map((o) => ({ key: `list:${o.id}`, label: o.name || t("item.naamloos"), color: o.color, items: items.filter((i) => i.source === "notes" && i.listId === o.id) })),
    ...(key.startsWith("folder:") ? [] : [{ key: ZONDER_LIJST, label: t("notities2.zonderLijst"), items: los }]),
    ...(gedeeld.length ? [{ key: GEDEELD_MET_MIJ, label: t("teller.gedeeldMetMij"), items: gedeeld }] : []),
  ];
}

// --- Sjablonen voor een nieuwe notitie --------------------------------------------------------------------------

export const NOTITIE_SJABLONEN = ["notulen", "briefing", "brainstorm"] as const;
export type NotitieSjabloon = (typeof NOTITIE_SJABLONEN)[number];
export const sjabloonNaam = (s: NotitieSjabloon) => t(`notities2.sjabloon.${s}` as TekstKey);
export const isNotitieSjabloon = (s: string): s is NotitieSjabloon => (NOTITIE_SJABLONEN as readonly string[]).includes(s);

const KOPPEN: Record<NotitieSjabloon, string> = {
  notulen: "## Wie waren erbij\n\n## Wat is besproken\n\n- \n\n## Wat is besloten\n\n- \n\n## Wie doet wat\n\n- [ ] \n",
  briefing: "## Waar gaat het over\n\n## Voor wie is het\n\n## Wat moet er komen\n\n- \n\n## Wanneer moet het klaar zijn\n\n## Wat is er al\n",
  brainstorm: "## De vraag\n\n## Alle ideeën\n\n- \n\n## De beste drie\n\n1. \n\n## Wat doen we nu\n\n- [ ] \n",
};

/** De titel en de koppen van een sjabloon. Notulen krijgen de datum in de titel; `datum` is al opgemaakt ("22 dec"). */
export function notitieUitSjabloon(s: NotitieSjabloon, datum: string): { title: string; markdown: string } {
  return { title: s === "notulen" ? t("notities2.sjabloon.notulenTitel", { datum }) : sjabloonNaam(s), markdown: KOPPEN[s] };
}
