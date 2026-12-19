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
  /** Functies uit Homebase Labs die voor de melder aan staan, zodat een fout in een Labs-functie herkenbaar is. */
  labs?: readonly string[];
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
    ...(ctx.labs?.length ? [`- Homebase Labs: ${ctx.labs.map(code).join(", ")}`] : []),
    `- Melding: ${code(ctx.reference)}`,
    "",
    "<sub>Verstuurd met de feedbackknop van Homebase.</sub>",
  ];
  return lines.join("\n");
}

// --- Mail als feedback is opgelost --------------------------------------------------------------------------------

export interface ResolvedMailInput {
  /** Naam van de melder. */
  name: string;
  kind: FeedbackKind;
  title: string;
  reference: string;
  issueUrl: string;
  /** Wie het oploste (auteur van de commit), als dat bekend is. */
  resolvedBy: string | null;
  commitUrl: string | null;
  commitSha: string | null;
  commitMessage: string | null;
  appUrl: string;
}

const RESOLVED_LINE: Record<FeedbackKind, string> = {
  bug: "De fout die je meldde is opgelost.",
  feature: "Je idee zit nu in Homebase.",
  other: "Je melding is afgehandeld.",
};

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Alleen http(s)-links in de mail. */
function safeUrl(u: string | null): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Onderwerp, platte tekst en HTML van de mail aan de melder. Puur, zodat het te testen is. */
export function resolvedMail(m: ResolvedMailInput): { subject: string; text: string; html: string } {
  const first = cleanTitle(m.name).split(" ")[0] || "daar";
  const title = cleanTitle(m.title);
  const by = m.resolvedBy ? cleanTitle(m.resolvedBy) : null;
  const issueUrl = safeUrl(m.issueUrl);
  const commitUrl = safeUrl(m.commitUrl);
  const shortSha = m.commitSha ? m.commitSha.replace(/[^0-9a-f]/gi, "").slice(0, 7) : null;
  const commitMessage = m.commitMessage ? cleanTitle(m.commitMessage) : null;
  const appUrl = safeUrl(m.appUrl) ?? "https://homebase.dashboard-exit.com";
  const subject = cap(`Opgelost: ${title}`, 150);

  const text = [
    `Hoi ${first},`,
    "",
    `${RESOLVED_LINE[m.kind]}`,
    "",
    `Je feedback: "${title}" (melding ${m.reference})`,
    by ? `Opgelost door: ${by}` : null,
    commitUrl ? `Wijziging${shortSha ? ` ${shortSha}` : ""}${commitMessage ? ` (${commitMessage})` : ""}: ${commitUrl}` : null,
    issueUrl ? `Melding op GitHub: ${issueUrl}` : null,
    "",
    "Meestal zie je het meteen in Homebase. In de desktop-app soms pas na herstarten.",
    "",
    "Bedankt voor het melden! Nog iets? Gebruik gerust weer de knop Feedback geven in Homebase.",
    "",
    "Groet,",
    "Homebase",
    appUrl,
  ]
    .filter((l) => l !== null)
    .join("\n");

  // Tabellen en inline-stijlen: Outlook en Gmail negeren de meeste moderne CSS. Kleuren uit globals.css (licht thema).
  const C = { bg: "#f4f6f1", card: "#ffffff", ink: "#161616", muted: "#5f625c", line: "#e6eadf", green: "#568100", greenInk: "#365a00", greenSoft: "#ebf7de", chip: "#f3f5ef" };
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
  const initials = by
    ? by
        .split(/[\s._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]!.toUpperCase())
        .join("")
    : "";
  const label = (t: string) =>
    `<td style="padding:0 0 6px;font:600 11px/1.4 ${font};letter-spacing:.06em;text-transform:uppercase;color:${C.muted}">${t}</td>`;
  const detail = (title: string, body: string) =>
    `<tr><td style="padding:16px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${label(title)}</tr><tr><td>${body}</td></tr></table></td></tr>`;
  const button = (href: string, text: string, primary: boolean) =>
    `<a href="${escapeHtml(href)}" style="display:inline-block;padding:11px 18px;margin:0 8px 8px 0;border-radius:10px;font:600 14px/1 ${font};text-decoration:none;${
      primary ? `background:${C.green};color:#ffffff;border:1px solid ${C.green}` : `background:#ffffff;color:${C.ink};border:1px solid ${C.line}`
    }">${escapeHtml(text)}</a>`;

  const byHtml = by
    ? detail(
        "Opgelost door",
        `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:32px;height:32px;border-radius:16px;background:${C.greenSoft};color:${C.greenInk};font:700 12px/32px ${font};text-align:center">${escapeHtml(initials)}</td>
<td style="padding-left:10px;font:600 15px/1.4 ${font};color:${C.ink}">${escapeHtml(by)}</td></tr></table>`,
      )
    : "";
  const commitHtml = commitUrl
    ? detail(
        "Wijziging",
        `<a href="${escapeHtml(commitUrl)}" style="display:inline-block;padding:3px 8px;border-radius:6px;background:${C.chip};border:1px solid ${C.line};font:600 13px/1.4 ${mono};color:${C.greenInk};text-decoration:none">${escapeHtml(shortSha ?? "commit")}</a>${
          commitMessage ? `<span style="font:14px/1.5 ${font};color:${C.ink}">&nbsp; ${escapeHtml(commitMessage)}</span>` : ""
        }`,
      )
    : "";
  const buttons = [commitUrl ? button(commitUrl, "Bekijk de wijziging", true) : "", issueUrl ? button(issueUrl, "Bekijk de melding", !commitUrl) : ""].join("");

  const html = `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(RESOLVED_LINE[m.kind])} ${by ? `Opgelost door ${escapeHtml(by)}.` : ""}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 20px"><a href="${escapeHtml(appUrl)}" style="text-decoration:none"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="cid:homebase-logo" width="36" height="36" alt="" style="display:block;border:0;border-radius:9px"></td>
<td style="padding-left:10px;font:800 20px/1 'Arial Black',${font};color:${C.ink};letter-spacing:-.01em">Homebase</td></tr></table></a></td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:16px;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="height:4px;background:${C.green};line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:28px 32px 8px">
<span style="display:inline-block;padding:5px 10px;border-radius:999px;background:${C.greenSoft};color:${C.greenInk};font:700 12px/1 ${font}">&#10003;&nbsp; Opgelost</span>
<h1 style="margin:16px 0 6px;font:700 24px/1.25 ${font};color:${C.ink};letter-spacing:-.01em">Hoi ${escapeHtml(first)}, je feedback is opgelost</h1>
<p style="margin:0;font:15px/1.55 ${font};color:${C.muted}">${RESOLVED_LINE[m.kind]} Bedankt dat je het liet weten!</p>
</td></tr>
<tr><td style="padding:16px 32px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.chip};border:1px solid ${C.line};border-radius:12px"><tr><td style="padding:14px 16px">
<div style="font:600 11px/1.4 ${font};letter-spacing:.06em;text-transform:uppercase;color:${C.muted};margin-bottom:4px">Je melding &middot; ${escapeHtml(m.reference)}</div>
<div style="font:600 16px/1.4 ${font};color:${C.ink}">${escapeHtml(title)}</div>
</td></tr></table>
</td></tr>
<tr><td style="padding:0 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${byHtml}${commitHtml}</table></td></tr>
${buttons ? `<tr><td style="padding:24px 32px 0">${buttons}</td></tr>` : ""}
<tr><td style="padding:16px 32px 28px;font:14px/1.55 ${font};color:${C.muted}">Meestal zie je het meteen in Homebase. In de desktop-app soms pas na herstarten.</td></tr>
</table></td></tr>
<tr><td style="padding:20px 8px 0;font:13px/1.55 ${font};color:${C.muted};text-align:center">
Nog iets? Gebruik gerust weer <strong style="color:${C.ink}">Feedback geven</strong> onderaan de zijbalk in <a href="${escapeHtml(appUrl)}" style="color:${C.greenInk}">Homebase</a>.<br>
Je krijgt deze mail omdat je deze feedback hebt gestuurd.
</td></tr>
</table></td></tr></table>
</body></html>`;
  return { subject, text, html };
}
