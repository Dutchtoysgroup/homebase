import { datum } from "./paginasjablonen";

/**
 * Een eigen pagina als sjabloon voor je team (docs/ux-oplevering/teamsjablonen.md). Zo'n sjabloon is een gewone pagina in
 * het team, met een kenmerk in `pages.content.teamsjabloon`: bewerken, versies, bestanden en rechten werken dus zoals
 * overal. De zijbalk, zoeken en verwijzen slaan hem over; je vindt hem in de galerij. Puur, ook voor de browser.
 */
export interface TeamSjabloonKenmerk {
  /** Eén regel: waarvoor gebruik je hem? */
  kort: string;
  /** Nieuwe pagina's krijgen de datum van vandaag achter de titel. */
  datum: boolean;
}

export interface TeamSjabloon extends TeamSjabloonKenmerk {
  id: string;
  naam: string;
  icoon: string | null;
  spaceId: string;
  team: string;
  maker: string | null;
  /** Je mag in dit team bewerken, dus ook het sjabloon. */
  magAanpassen: boolean;
}

export const MAX_NAAM = 100;
export const MAX_KORT = 120;

/** Het kenmerk uit `pages.content`, of null als het geen teamsjabloon is. */
export function teamSjabloonVan(content: unknown): TeamSjabloonKenmerk | null {
  const k = content && typeof content === "object" ? (content as { teamsjabloon?: unknown }).teamsjabloon : null;
  if (!k || typeof k !== "object") return null;
  const { kort, datum: d } = k as { kort?: unknown; datum?: unknown };
  return { kort: typeof kort === "string" ? kort : "", datum: d === true };
}

/** `pages.content` zonder het kenmerk; de rest blijft staan. */
export function zonderTeamSjabloon(content: unknown): unknown {
  if (!teamSjabloonVan(content)) return content;
  const { teamsjabloon: _weg, ...rest } = content as Record<string, unknown>;
  return Object.keys(rest).length ? rest : null;
}

/** De titel van een nieuwe pagina. Zonder datum eindigt hij op een spatie: dan typ je er zelf iets achter. */
export const teamSjabloonTitel = (s: Pick<TeamSjabloon, "naam" | "datum">, nu = new Date()) =>
  s.naam ? `${s.naam} ${s.datum ? datum(nu, { day: "numeric", month: "long" }) : ""}` : "";

const MAAND = "jan(?:uari|\\.)?|feb(?:ruari|\\.)?|maart|mrt\\.?|apr(?:il|\\.)?|mei|juni?|juli?|aug(?:ustus|\\.)?|sep(?:tember|t?\\.)?|sept|okt(?:ober|\\.)?|nov(?:ember|\\.)?|dec(?:ember|\\.)?";
const DATUM = new RegExp(
  `(?:(?:maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|ma|di|wo|do|vr|za|zo)\\s+)?(?:\\b\\d{1,2}\\s+(?:${MAAND})(?![\\p{L}])(?:\\s+\\d{4})?|\\b\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b)`,
  "iu",
);

/** "Weekstart 22 december" wordt "Weekstart", met de datum als keuze: volgende week is het een andere. */
export function naamUitTitel(titel: string): { naam: string; datum: boolean } {
  const kaal = titel.trim();
  if (!DATUM.test(kaal)) return { naam: kaal.slice(0, MAX_NAAM), datum: false };
  const naam = kaal.replace(DATUM, " ").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").replace(/^[\s,:|–—-]+|[\s,:|–—-]+$/g, "");
  return { naam: naam.slice(0, MAX_NAAM), datum: true };
}

type Los = Record<string, unknown>;
const isObject = (v: unknown): v is Los => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/**
 * Blokken klaar om opnieuw te gebruiken: vinkjes uit, geen blok-id's (die horen bij één pagina), en een collega, team of
 * to-do in de tekst wordt gewone tekst. Anders krijgt een collega een melding bij elke pagina die iemand uit het sjabloon
 * maakt, en verwijst een nieuwe pagina naar werk van vorige keer. Verwijzingen naar pagina's blijven.
 */
export function schoneBlokken<T>(waarde: T, bovenste = true): T {
  if (Array.isArray(waarde)) return waarde.map((v) => schoneBlokken(v, bovenste)) as T;
  if (!isObject(waarde)) return waarde;
  const props = isObject(waarde.props) ? waarde.props : {};
  if (waarde.type === "mention" && props.kind !== "page") {
    const label = String(props.label ?? "");
    return { type: "text", text: props.kind === "task" ? label : `@${label}`, styles: {} } as T;
  }
  const uit: Los = {};
  for (const [k, v] of Object.entries(waarde)) {
    // Alleen blokken hebben een id; een kolom of tabelcel in de props blijft zoals hij is.
    if (k === "id" && "type" in waarde) continue;
    uit[k] = k === "props" ? (waarde.type === "checkListItem" ? { ...props, checked: false } : v) : schoneBlokken(v, false);
  }
  return uit as T;
}

/** Elk blok langs, ook wat eronder of in kolommen staat. Geeft `houd` false, dan valt het blok weg. */
export function filterBlokken(blokken: readonly unknown[], houd: (blok: { type: string; props: Los }) => boolean): unknown[] {
  return blokken.flatMap((b) => {
    if (!isObject(b)) return [];
    if (!houd({ type: String(b.type), props: isObject(b.props) ? b.props : {} })) return [];
    return [Array.isArray(b.children) && b.children.length ? { ...b, children: filterBlokken(b.children, houd) } : b];
  });
}

/** Eigen sjablonen op naam, uitleg en team. Zonder zoekwoord allemaal. */
export function zoekTeamSjablonen(vraag: string, lijst: readonly TeamSjabloon[]): TeamSjabloon[] {
  const q = vraag.trim().toLocaleLowerCase("nl").split(/\s+/).filter(Boolean);
  return lijst.filter((s) => {
    const tekst = `${s.naam} ${s.kort} ${s.team}`.toLocaleLowerCase("nl");
    return q.every((w) => tekst.includes(w));
  });
}

/** Op een lege pagina: wat bij de titel past, en anders wat van dit team is. De nieuwste eerst, zoals de lijst binnenkomt. */
export function voorgesteldeTeamSjablonen(lijst: readonly TeamSjabloon[], { titel = "", spaceId }: { titel?: string; spaceId: string }, aantal = 3): TeamSjabloon[] {
  const w = naamUitTitel(titel).naam.toLocaleLowerCase("nl");
  const past = w.length >= 3 ? lijst.filter((s) => s.naam.toLocaleLowerCase("nl").startsWith(w) || w.startsWith(s.naam.toLocaleLowerCase("nl"))) : [];
  return [...new Set([...past, ...lijst.filter((s) => s.spaceId === spaceId)])].slice(0, aantal);
}
