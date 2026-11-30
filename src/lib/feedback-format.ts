/**
 * Opmaak van feedback als GitHub-issue. Puur (geen database, geen netwerk), zodat het te testen is en ook in de
 * browser kan draaien. De repo is openbaar: alles wat een gebruiker typt komt er als platte tekst in. De melder staat
 * erin met de naam van zijn account (geen e-mailadres).
 */

export const FEEDBACK_KINDS = {
  bug: { label: "Bug", hint: "Iets werkt niet zoals het hoort", ghLabel: "bug", color: "d73a4a", ghDescription: "Iets werkt niet" },
  feature: { label: "Functieverzoek", hint: "Een idee of wens voor Homebase", ghLabel: "enhancement", color: "a2eeef", ghDescription: "Nieuwe functie of verbetering" },
  other: { label: "Anders", hint: "Een vraag, compliment of iets anders", ghLabel: "feedback", color: "c5def5", ghDescription: "Feedback uit Homebase" },
} as const;

export type FeedbackKind = keyof typeof FEEDBACK_KINDS;
export const FEEDBACK_KIND_IDS = Object.keys(FEEDBACK_KINDS) as FeedbackKind[];

export const FEEDBACK_LIMITS = {
  titleMin: 3,
  title: 120,
  description: 5000,
  perHour: 5,
  perDay: 20,
} as const;

export const NOT_CONFIGURED = "Feedback sturen staat nog niet aan: de koppeling met GitHub is nog niet ingesteld. Laat het de beheerder weten.";

/** Stuurtekens weg (behalve regeleinde en tab in lopende tekst). */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩]/g;

function cap(s: string, max: number) {
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

/** Titel: één regel, zonder stuurtekens, afgekapt. */
export function cleanTitle(s: string): string {
  return cap(s.replace(CONTROL, "").replace(/\s+/g, " ").trim(), FEEDBACK_LIMITS.title);
}

/** Omschrijving: regeleinden blijven, stuurtekens niet; afgekapt op de maximale lengte. */
export function cleanText(s: string): string {
  const t = s.replace(/\r\n?/g, "\n").replace(CONTROL, "").replace(/\n{4,}/g, "\n\n\n").trim();
  return t.length > FEEDBACK_LIMITS.description ? t.slice(0, FEEDBACK_LIMITS.description).trimEnd() + "\n… (afgekapt)" : t;
}

/**
 * Alleen het pad van de pagina waar iemand was (zonder domein, zoekopdracht of #), zodat er geen zoektermen of
 * andere persoonlijke dingen in het openbare issue komen. Pagina-id's blijven staan: daar is een pagina mee te vinden.
 */
export function cleanRoute(s: string | undefined | null): string | null {
  if (!s) return null;
  let path = s.trim();
  try {
    path = new URL(path, "https://x.invalid").pathname;
  } catch {
    return null;
  }
  path = path.replace(/[^A-Za-z0-9/_\-.~%()]/g, "");
  return path.startsWith("/") ? cap(path, 200) : null;
}

const PLATFORMS: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };
export const platformName = (p: string | undefined | null) => (p ? PLATFORMS[p] ?? p.replace(/[^\w.-]/g, "").slice(0, 20) : null);

/** "Chrome 142 op macOS" uit een user-agent; grof, maar genoeg om een fout na te spelen. */
export function describeUserAgent(ua: string | undefined | null): string | null {
  if (!ua) return null;
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows NT/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  const major = (re: RegExp) => ua.match(re)?.[1];
  const browser =
    (major(/Electron\/(\d+)/) && `Electron ${major(/Electron\/(\d+)/)} (Chrome ${major(/Chrome\/(\d+)/) ?? "?"})`) ||
    (major(/Edg\/(\d+)/) && `Edge ${major(/Edg\/(\d+)/)}`) ||
    (major(/OPR\/(\d+)/) && `Opera ${major(/OPR\/(\d+)/)}`) ||
    (major(/Firefox\/(\d+)/) && `Firefox ${major(/Firefox\/(\d+)/)}`) ||
    (major(/CriOS\/(\d+)/) && `Chrome ${major(/CriOS\/(\d+)/)}`) ||
    (major(/Chrome\/(\d+)/) && `Chrome ${major(/Chrome\/(\d+)/)}`) ||
    (/Safari\//.test(ua) && major(/Version\/(\d+)/) && `Safari ${major(/Version\/(\d+)/)}`) ||
    null;
  if (!browser && !os) return "onbekend";
  return [browser ?? "onbekende browser", os].filter(Boolean).join(" op ");
}

/** Waarde als inline code: zonder backticks en regeleinden, zodat hij er niet uit kan breken. */
function code(s: string) {
  const v = cap(s.replace(/[`\r\n]/g, "").replace(CONTROL, "").trim(), 200);
  return v ? "`" + v + "`" : "—";
}

/** Platte tekst in een codeblok: geen Markdown, HTML, links of @-vermeldingen. Het hek is langer dan elke reeks backticks erin. */
export function plainBlock(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}

export interface FeedbackContext {
  kind: FeedbackKind;
  /** Naam van het account van de melder (komt uit Homebase, niet uit het formulier). Geen e-mailadres. */
  reporter: string;
  /** Korte verwijzing naar de regel in de eigen database. */
  reference: string;
  route: string | null;
  serverVersion: string;
  /** "web", "desktop" of "api". */
  via: "web" | "desktop" | "api";
  desktopVersion?: string | null;
  platform?: string | null;
  browser?: string | null;
}

export function issueBody(description: string, ctx: FeedbackContext): string {
  const where =
    ctx.via === "desktop"
      ? `Desktop-app${ctx.desktopVersion ? " " + ctx.desktopVersion : ""}${ctx.platform ? ` (${ctx.platform})` : ""}`
      : ctx.via === "api"
        ? "API of MCP"
        : "Web-app (browser)";
  const lines = [
    description ? plainBlock(description) : "_Geen omschrijving._",
    "",
    "---",
    "",
    "**Context** (automatisch toegevoegd)",
    "",
    `- Gemeld door: ${code(ctx.reporter)}`,
    `- Soort: ${FEEDBACK_KINDS[ctx.kind].label}`,
    `- Pagina: ${ctx.route ? code(ctx.route) : "—"}`,
    `- Homebase-versie: ${code(ctx.serverVersion)}`,
    `- Gebruikt in: ${code(where)}`,
    `- Browser en systeem: ${ctx.browser ? code(ctx.browser) : "—"}`,
    `- Melding: ${code(ctx.reference)}`,
    "",
    "<sub>Verstuurd met de feedbackknop van Homebase.</sub>",
  ];
  return lines.join("\n");
}
