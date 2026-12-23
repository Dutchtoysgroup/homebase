import type { NotificationItem, NotificationKind } from "./notifications";
import { formatDay } from "./datum";
import { t, type TekstKey } from "./teksten";

/**
 * Inbox naar nul (docs/ux-visie.md 4.1, Labs-flag `inbox-naar-nul`): het pure model. Geen database en geen React,
 * zodat het te testen is en in de browser en op de server hetzelfde rekent.
 *
 * - Eén regel per item: meldingen groeperen per pagina (pageId); meldingen zonder pagina blijven losse regels.
 * - Afgehandeld = gelezen (readAt). Later = `details.later = { tot, ofEerder, gezetOp }` plus readAt en mailedAt.
 *   Terug van later = weer ongelezen, met `details.terugOm` ("tijd" of "activiteit"), `terugOp`, en bij tijd
 *   `terugTot`, bij activiteit `terugWie` en `terugSoort` (besluit 8; geen migratie).
 * - Later kan hooguit 90 dagen vooruit: gelezen meldingen worden na 180 dagen opgeruimd (T6).
 */

export const LAB = "inbox-naar-nul" as const;

/** De weergaven: Te doen (ongelezen), Later, Afgehandeld (gelezen), en de bestaande filters. */
export const INBOX_WEERGAVEN = ["todo", "later", "done", "mentions", "assigned", "saved"] as const;
export type InboxWeergave = (typeof INBOX_WEERGAVEN)[number];
export const isWeergave = (v: unknown): v is InboxWeergave => typeof v === "string" && (INBOX_WEERGAVEN as readonly string[]).includes(v);

/** Hoeveel regels per keer (bladeren per regel, niet per melding: T5). */
export const REGELS_PER_KEER = 40;
/** Hoeveel meldingen per regel we hooguit ophalen (de rest telt wel mee in "en meer"). */
export const MELDINGEN_PER_REGEL = 50;
/** Hoe ver vooruit later mag (T6). */
export const LATER_MAX_DAGEN = 90;

export interface LaterInfo {
  tot: string;
  ofEerder: boolean;
  gezetOp?: string;
}

export interface TerugInfo {
  om: "tijd" | "activiteit";
  op: string;
  /** Bij tijd: het moment dat je zelf koos. */
  tot?: string;
  /** Bij activiteit: wie er iets deed, en wat voor melding dat was. */
  wie?: string;
  soort?: string;
}

/**
 * Een melding zoals de Inbox hem ophaalt: de gewone melding plus wie hem veroorzaakte (voor de avatars), en of het een
 * open vraag aan jou is (een update met een vraagteken; dezelfde regel als "Wacht op jou" in Dagstart).
 */
export type InboxMelding = NotificationItem & { actorId: string | null; vraag?: boolean };

/** De soorten voor de samenvatting ("3 updates, 1 vermelding"), in deze volgorde. */
export const SOORTEN = ["update", "vermelding", "toewijzing", "wijziging", "herinnering", "automatisering", "gedeeld", "ruimte", "vraag"] as const;
export type Soort = (typeof SOORTEN)[number];

const SOORT_VAN: Record<NotificationKind, Soort> = {
  comment: "update",
  mention: "vermelding",
  assigned: "toewijzing",
  boardOwner: "toewijzing",
  change: "wijziging",
  reminder: "herinnering",
  automation: "automatisering",
  share: "gedeeld",
  space: "ruimte",
  staleBoard: "vraag",
  teamRequest: "vraag",
};
export const soortVan = (kind: NotificationKind): Soort => SOORT_VAN[kind] ?? "update";

/** Vermeldingen, vragen en toewijzingen staan bovenaan (2.2 Slim: ordenen, niet verbergen). */
const VOOR_JOU = new Set<NotificationKind>(["mention", "assigned", "boardOwner", "staleBoard", "teamRequest"]);

export interface InboxRegel {
  /** De pagina-id, of "n:<melding-id>" voor een losse melding zonder pagina. */
  key: string;
  /** De pagina waar de regel over gaat, als je er (nog) bij kunt. */
  pageId: string | null;
  titel: string | null;
  /** Is het een item op een bord: het bord. */
  itemOf: string | null;
  bord: string | null;
  /** Alle meldingen in deze regel (voor afhandelen en ongedaan maken), nieuwste eerst. */
  ids: string[];
  ongelezen: number;
  /** Per soort hoeveel (alleen de soorten die voorkomen). */
  soorten: Partial<Record<Soort, number>>;
  /** Wie er iets deed, nieuwste eerst, zonder jezelf. */
  wie: { id: string | null; naam: string }[];
  /** Het moment van de laatste melding. */
  laatste: string;
  /** De losse gebeurtenissen, nieuwste eerst (hooguit MELDINGEN_PER_REGEL). */
  meldingen: InboxMelding[];
  /** Waar R op antwoordt: de nieuwste update waarop je mag antwoorden. */
  antwoordOp: string | null;
  bewaard: boolean;
  later: LaterInfo | null;
  terug: TerugInfo | null;
  /** Een collega vroeg je iets in een update, en daar is nog niet op geantwoord. */
  vraag: boolean;
  voorJou: boolean;
  /** De deadline van het item, zolang het open is. */
  deadline: string | null;
  /** Je mag reageren (een nieuwe update schrijven) op deze pagina. */
  magReageren: boolean;
  /** "Ik pak het op": de personenkolom van het bord, als je het item mag bewerken. */
  persoonKolom: string | null;
}

/** Wat de server per bord en pagina nog meegeeft. */
export interface RegelContext {
  borden?: ReadonlyMap<string, { titel: string; persoonKolom: string | null }>;
  /** Per pagina-id: mag je reageren, mag je bewerken. */
  rechten?: ReadonlyMap<string, { reageren: boolean; bewerken: boolean }>;
  /** Per pagina-id: de deadline van een open item (alleen als jij die kolom mag zien). */
  deadlines?: ReadonlyMap<string, string>;
}

export function laterVan(details: Record<string, unknown> | null | undefined): LaterInfo | null {
  const l = details?.later;
  if (!l || typeof l !== "object") return null;
  const { tot, ofEerder, gezetOp } = l as Record<string, unknown>;
  if (typeof tot !== "string" || Number.isNaN(Date.parse(tot))) return null;
  return { tot, ofEerder: ofEerder === true, ...(typeof gezetOp === "string" ? { gezetOp } : {}) };
}

export function terugVan(details: Record<string, unknown> | null | undefined): TerugInfo | null {
  const om = details?.terugOm;
  if (om !== "tijd" && om !== "activiteit") return null;
  const op = typeof details?.terugOp === "string" ? details.terugOp : "";
  return {
    om,
    op,
    ...(typeof details?.terugTot === "string" ? { tot: details.terugTot } : {}),
    ...(typeof details?.terugWie === "string" ? { wie: details.terugWie } : {}),
    ...(typeof details?.terugSoort === "string" ? { soort: details.terugSoort } : {}),
  };
}

/** De sleutel van de regel waar een melding in hoort. Een pagina waar je niet (meer) bij kunt, groepeert op de echte id. */
export const regelSleutel = (n: Pick<NotificationItem, "id" | "pageId">, echtePagina?: string | null) => echtePagina ?? n.pageId ?? `n:${n.id}`;

/**
 * Groepeer meldingen tot regels, één per item of pagina. `echtePagina` geeft per melding de pagina zoals hij in de
 * database staat (ook als je er niet meer bij kunt), zodat die meldingen toch samen één regel zijn.
 */
export function groepeer(meldingen: readonly InboxMelding[], mijnId: string, ctx: RegelContext = {}, echtePagina?: ReadonlyMap<string, string | null>): InboxRegel[] {
  const perSleutel = new Map<string, InboxMelding[]>();
  for (const n of meldingen) {
    const k = regelSleutel(n, echtePagina?.get(n.id));
    const lijst = perSleutel.get(k);
    if (lijst) lijst.push(n);
    else perSleutel.set(k, [n]);
  }
  const regels: InboxRegel[] = [];
  for (const [key, lijst] of perSleutel) {
    lijst.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const nieuwste = lijst[0];
    const pageId = lijst.find((n) => n.pageId)?.pageId ?? null;
    const soorten: Partial<Record<Soort, number>> = {};
    const wie: InboxRegel["wie"] = [];
    const gezien = new Set<string>();
    let later: LaterInfo | null = null;
    let terug: TerugInfo | null = null;
    for (const n of lijst) {
      const s = soortVan(n.kind);
      soorten[s] = (soorten[s] ?? 0) + 1;
      if (n.actorName && n.actorId !== mijnId) {
        const k = n.actorId ?? n.actorName;
        if (!gezien.has(k)) {
          gezien.add(k);
          wie.push({ id: n.actorId, naam: n.actorName });
        }
      }
      const l = laterVan(n.details);
      // De eerste die terugkomt, telt.
      if (l && (!later || l.tot < later.tot)) later = { tot: l.tot, ofEerder: later ? later.ofEerder && l.ofEerder : l.ofEerder };
      const tr = !n.read ? terugVan(n.details) : null;
      if (tr && (!terug || tr.op > terug.op)) terug = tr;
    }
    const recht = pageId ? ctx.rechten?.get(pageId) : undefined;
    const itemOf = lijst.find((n) => n.itemOf)?.itemOf ?? null;
    const bord = itemOf ? ctx.borden?.get(itemOf) : undefined;
    const vraag = lijst.some((n) => n.vraag && !n.read);
    regels.push({
      key,
      pageId,
      titel: lijst.find((n) => n.pageTitle)?.pageTitle ?? null,
      itemOf,
      bord: bord?.titel ?? null,
      ids: lijst.map((n) => n.id),
      ongelezen: lijst.filter((n) => !n.read).length,
      soorten,
      wie,
      laatste: nieuwste.createdAt,
      meldingen: lijst,
      antwoordOp: (lijst.find((n) => n.canReply && typeof n.details?.commentId === "string")?.details?.commentId as string | undefined) ?? null,
      bewaard: lijst.some((n) => n.saved),
      later,
      terug,
      vraag,
      voorJou: vraag || lijst.some((n) => VOOR_JOU.has(n.kind) && !n.read),
      deadline: (pageId && ctx.deadlines?.get(pageId)) || null,
      magReageren: Boolean(recht?.reageren),
      persoonKolom: recht?.bewerken && bord?.persoonKolom ? bord.persoonKolom : null,
    });
  }
  return regels;
}

/**
 * De volgorde per weergave. Te doen: wat van later terugkwam bovenaan (nieuwste terugkomer eerst), dan wat voor jou
 * is (vermeldingen, toewijzingen, vragen), dan de rest; binnen elk blok de nieuwste eerst. Later: wat het eerst
 * terugkomt eerst. De rest: nieuwste eerst. De server sorteert de regels in SQL op precies deze manier.
 */
export function sorteer(regels: InboxRegel[], weergave: InboxWeergave): InboxRegel[] {
  const nieuwsteEerst = (a: InboxRegel, b: InboxRegel) => b.laatste.localeCompare(a.laatste) || a.key.localeCompare(b.key);
  const kopie = [...regels];
  if (weergave === "todo") {
    return kopie.sort((a, b) => {
      if (Boolean(a.terug) !== Boolean(b.terug)) return a.terug ? -1 : 1;
      if (a.terug && b.terug && a.terug.op !== b.terug.op) return b.terug.op.localeCompare(a.terug.op);
      if (a.voorJou !== b.voorJou) return a.voorJou ? -1 : 1;
      return nieuwsteEerst(a, b);
    });
  }
  if (weergave === "later") return kopie.sort((a, b) => (a.later?.tot ?? "").localeCompare(b.later?.tot ?? "") || nieuwsteEerst(a, b));
  return kopie.sort(nieuwsteEerst);
}

/** Is de regel in deze weergave "nog te doen"? (bepaalt of hij na afhandelen uit de lijst glijdt) */
export function verdwijntNaAfhandelen(weergave: InboxWeergave): boolean {
  return weergave === "todo" || weergave === "later" || weergave === "done";
}

// --- Teksten -------------------------------------------------------------------------------------

const SOORT_TEKST: Record<Soort, [TekstKey, TekstKey]> = {
  update: ["inboxNul.soort.update.1", "inboxNul.soort.update.n"],
  vermelding: ["inboxNul.soort.vermelding.1", "inboxNul.soort.vermelding.n"],
  toewijzing: ["inboxNul.soort.toewijzing.1", "inboxNul.soort.toewijzing.n"],
  wijziging: ["inboxNul.soort.wijziging.1", "inboxNul.soort.wijziging.n"],
  herinnering: ["inboxNul.soort.herinnering.1", "inboxNul.soort.herinnering.n"],
  automatisering: ["inboxNul.soort.automatisering.1", "inboxNul.soort.automatisering.n"],
  gedeeld: ["inboxNul.soort.gedeeld.1", "inboxNul.soort.gedeeld.n"],
  ruimte: ["inboxNul.soort.ruimte.1", "inboxNul.soort.ruimte.n"],
  vraag: ["inboxNul.soort.vraag.1", "inboxNul.soort.vraag.n"],
};

/** "3 updates, 1 vermelding". */
export function samenvatting(soorten: Partial<Record<Soort, number>>): string {
  return SOORTEN.filter((s) => soorten[s])
    .map((s) => (soorten[s] === 1 ? t(SOORT_TEKST[s][0]) : t(SOORT_TEKST[s][1], { n: soorten[s]! })))
    .join(", ");
}

/** "Kim", "Kim en Joost", "Kim, Joost en 2 anderen". */
export function wieTekst(wie: readonly { naam: string }[], max = 2): string {
  const namen = wie.map((w) => w.naam.split(" ")[0]);
  if (namen.length === 0) return "";
  if (namen.length === 1) return namen[0];
  if (namen.length <= max) return t("inboxNul.wie.twee", { a: namen.slice(0, -1).join(", "), b: namen.at(-1)! });
  const rest = namen.length - max;
  return t(rest === 1 ? "inboxNul.wie.enEen" : "inboxNul.wie.enMeer", { namen: namen.slice(0, max).join(", "), n: rest });
}

const TZ = "Europe/Amsterdam";
const dagNaam = new Intl.DateTimeFormat("nl-NL", { weekday: "short", timeZone: TZ });
const dagVoluit = new Intl.DateTimeFormat("nl-NL", { weekday: "long", timeZone: TZ });
const datumKort = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: TZ });

/** Datum en tijd in Nederlandse tijd, als { dag: "2026-12-19", tijd: "09:00", weekdag: 1 (ma) … 7 (zo) }. */
export function lokaal(d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { dag: `${p.year}-${p.month}-${p.day}`, tijd: `${p.hour}:${p.minute}`, weekdag: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) + 1 };
}

/** Een dag en tijd in Nederlandse tijd als echt tijdstip (ook rond de wisseling van zomer- naar wintertijd). */
export function lokaalNaarDatum(dag: string, tijd: string): Date {
  const [y, m, d] = dag.split("-").map(Number);
  const [h, mi] = tijd.split(":").map(Number);
  const doel = Date.UTC(y, m - 1, d, h, mi);
  let gok = doel;
  for (let i = 0; i < 3; i++) {
    const l = lokaal(new Date(gok));
    const [ly, lm, ld] = l.dag.split("-").map(Number);
    const [lh, lmi] = l.tijd.split(":").map(Number);
    const verschil = Date.UTC(ly, lm - 1, ld, lh, lmi) - doel;
    if (!verschil) break;
    gok -= verschil;
  }
  return new Date(gok);
}

export function plusDagen(dag: string, n: number): string {
  const [y, m, d] = dag.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const zonderNul = (tijd: string) => tijd.replace(/^0/, "");

/** Kort moment in de toekomst of het verleden: "14:00", "morgen 9:00", "ma 9:00", "21 dec 9:00". */
export function kortMoment(iso: string, nu: Date = new Date()): string {
  const d = new Date(iso);
  const l = lokaal(d);
  const vandaag = lokaal(nu).dag;
  const tijd = zonderNul(l.tijd);
  if (l.dag === vandaag) return tijd;
  if (l.dag === plusDagen(vandaag, 1)) return t("inboxNul.moment.morgen", { tijd });
  if (l.dag === plusDagen(vandaag, -1)) return t("inboxNul.moment.gisteren", { tijd });
  const afstand = Math.abs(Date.parse(l.dag) - Date.parse(vandaag)) / 86_400_000;
  if (afstand < 7) return `${dagNaam.format(d)} ${tijd}`;
  return `${datumKort.format(d)} ${tijd}`;
}

/** Het moment dat je zelf koos, altijd met de dag erbij, ook op die dag zelf: "maandag 9:00", "21 dec 9:00". */
export function dagMoment(iso: string, nu: Date = new Date()): string {
  const d = new Date(iso);
  const l = lokaal(d);
  const afstand = Math.abs(Date.parse(l.dag) - Date.parse(lokaal(nu).dag)) / 86_400_000;
  return `${afstand < 7 ? dagVoluit.format(d) : datumKort.format(d)} ${zonderNul(l.tijd)}`;
}

/** "Herinnering: je zei maandag 9:00", bij een herinnering die je zelf zette; de titel staat al in de regel (IB-12). */
export function herinneringTekst(details: Record<string, unknown> | null | undefined, nu: Date = new Date()): string | null {
  if (details?.when !== "set" || typeof details.at !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(details.at);
  return m ? t("inboxNul.herinneringZei", { wanneer: dagMoment(lokaalNaarDatum(m[1], m[2] ?? "09:00").toISOString(), nu) }) : null;
}

/** "deadline vr 25 dec", in de regel van de Inbox. */
export const deadlineTekst = (deadline: string, today?: string) => t("inboxNul.deadline", { dag: formatDay(deadline, { inZin: true, today }) });

/** Wanneer de laatste melding kwam, kort: "zojuist", "12 min", "3 uur", "gisteren", "ma", "21 dec". */
export function geleden(iso: string, nu: Date = new Date()): string {
  const s = (nu.getTime() - Date.parse(iso)) / 1000;
  if (s < 60) return t("inboxNul.geleden.zojuist");
  if (s < 3600) return t("inboxNul.geleden.min", { n: Math.floor(s / 60) });
  const d = new Date(iso);
  if (lokaal(d).dag === lokaal(nu).dag) return t("inboxNul.geleden.uur", { n: Math.floor(s / 3600) });
  if (lokaal(d).dag === plusDagen(lokaal(nu).dag, -1)) return t("inboxNul.geleden.gisteren");
  if (s < 6 * 86_400) return dagNaam.format(d);
  return datumKort.format(d);
}

/** Waarom een regel terugkwam: "Kim reageerde", "Je zei ma 9:00". */
export function terugReden(terug: TerugInfo, nu: Date = new Date()): string {
  if (terug.om === "activiteit") {
    const wie = terug.wie?.split(" ")[0] ?? t("inboxNul.terug.iemand");
    const soort = terug.soort as NotificationKind | undefined;
    const key: TekstKey =
      soort === "comment" || soort === "mention"
        ? "inboxNul.terug.reageerde"
        : soort === "change"
          ? "inboxNul.terug.wijzigde"
          : soort === "assigned"
            ? "inboxNul.terug.zette"
            : "inboxNul.terug.deedIets";
    return t(key, { wie });
  }
  return t("inboxNul.terug.tijd", { wanneer: dagMoment(terug.tot ?? terug.op, nu) });
}

// --- Later --------------------------------------------------------------------------------------

export interface LaterKeuze {
  key: "vandaag" | "morgen" | "maandag" | "volgendeWeek" | "deadline";
  label: string;
  /** Kort moment erachter: "14:00", "morgen 9:00". */
  wanneer: string;
  tot: string;
}

/**
 * De snelle keuzes voor later (in Nederlandse tijd): Vanmiddag 14:00 (vóór 12 uur) of Later vandaag (drie uur later,
 * tot 18 uur), Morgen 9:00, Maandag 9:00 en Volgende week (dezelfde dag, 9:00). Heeft het item een deadline in de
 * toekomst, dan ook Vóór de deadline: de laatste werkdag ervoor, 9:00. Die staat achteraan, zodat de cijfers van de
 * andere keuzes gelijk blijven. Dubbele momenten vallen weg.
 */
export function laterKeuzes(nu: Date = new Date(), deadline: string | null = null): LaterKeuze[] {
  const l = lokaal(nu);
  const uur = Number(l.tijd.slice(0, 2));
  const keuzes: Omit<LaterKeuze, "wanneer">[] = [];
  if (uur < 12) keuzes.push({ key: "vandaag", label: t("inboxNul.later.vanmiddag"), tot: lokaalNaarDatum(l.dag, "14:00").toISOString() });
  else if (uur < 18) keuzes.push({ key: "vandaag", label: t("inboxNul.later.laterVandaag"), tot: lokaalNaarDatum(l.dag, `${String(uur + 3).padStart(2, "0")}:00`).toISOString() });
  keuzes.push({ key: "morgen", label: t("inboxNul.later.morgen"), tot: lokaalNaarDatum(plusDagen(l.dag, 1), "09:00").toISOString() });
  const totMaandag = ((8 - l.weekdag) % 7) || 7;
  keuzes.push({ key: "maandag", label: t("inboxNul.later.maandag"), tot: lokaalNaarDatum(plusDagen(l.dag, totMaandag), "09:00").toISOString() });
  keuzes.push({ key: "volgendeWeek", label: t("inboxNul.later.volgendeWeek"), tot: lokaalNaarDatum(plusDagen(l.dag, 7), "09:00").toISOString() });
  if (deadline && deadline.slice(0, 10) > l.dag) {
    let dag = plusDagen(deadline.slice(0, 10), -1);
    while ([0, 6].includes(new Date(`${dag}T12:00:00Z`).getUTCDay())) dag = plusDagen(dag, -1);
    const tot = lokaalNaarDatum(dag, "09:00").toISOString();
    if (!laterFout(tot, nu)) keuzes.push({ key: "deadline", label: t("inboxNul.later.voorDeadline"), tot });
  }
  const gezien = new Set<string>();
  return keuzes
    .filter((k) => !gezien.has(k.tot) && gezien.add(k.tot))
    .map((k) => ({ ...k, wanneer: kortMoment(k.tot, nu) }));
}

/** Controleer een later-moment: in de toekomst en hooguit 90 dagen vooruit (T6). Geeft de fouttekst, of null. */
export function laterFout(tot: string, nu: Date = new Date()): string | null {
  const ms = Date.parse(tot);
  if (Number.isNaN(ms)) return t("inboxNul.later.ongeldig");
  if (ms <= nu.getTime()) return t("inboxNul.later.verleden");
  if (ms > nu.getTime() + LATER_MAX_DAGEN * 86_400_000) return t("inboxNul.later.teVer", { dagen: LATER_MAX_DAGEN });
  return null;
}

// --- Navigeren ----------------------------------------------------------------------------------

/**
 * Welke regel actief wordt als `weg` uit de lijst gaat: de volgende, of de vorige als het de laatste was. Nooit niets
 * zolang er nog iets staat, zodat de focus nooit op de pagina zelf belandt.
 */
export function volgendeNa(keys: readonly string[], weg: string): string | null {
  const i = keys.indexOf(weg);
  if (i < 0) return keys[0] ?? null;
  return keys[i + 1] ?? keys[i - 1] ?? null;
}

/** Eén stap omhoog of omlaag, binnen de lijst. */
export function stap(keys: readonly string[], actief: string | null, richting: 1 | -1): string | null {
  if (!keys.length) return null;
  const i = actief ? keys.indexOf(actief) : -1;
  if (i < 0) return keys[0];
  return keys[Math.min(keys.length - 1, Math.max(0, i + richting))];
}

/** Voeg een nieuwe bladzijde regels toe zonder dubbelen (er kan intussen iets bij zijn gekomen). */
export function voegToe(huidig: readonly InboxRegel[], erbij: readonly InboxRegel[]): InboxRegel[] {
  const gezien = new Set(huidig.map((r) => r.key));
  return [...huidig, ...erbij.filter((r) => !gezien.has(r.key))];
}
