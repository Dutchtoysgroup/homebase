import { t } from "./teksten";
import { shortDay } from "./away-model";
import { isTeLaat } from "./te-laat";

/**
 * Herinneringen en overzichtsmails: pure functies (geen database), zodat ze te testen zijn. Zie src/lib/digest.ts.
 */

export const DIGESTS = ["uit", "dagelijks", "wekelijks"] as const;
export type Digest = (typeof DIGESTS)[number];
export const DIGEST_TEXT: Record<Digest, { label: string; help: string }> = {
  uit: { label: "Geen overzichtsmail", help: "Je krijgt geen overzicht per mail." },
  dagelijks: { label: "Elke werkdag", help: "Op werkdagen om 8 uur: wat er vandaag en morgen moet, wat te laat is en wie je noemde." },
  wekelijks: { label: "Elke maandag", help: "Maandag om 8 uur: wat er deze week moet, wat te laat is en wie je noemde." },
};

/**
 * Deadlinemails (R53). Wie in een personenkolom van een item staat, krijgt een mail: een paar dagen ervoor en op de
 * dag zelf. Het team (de gedeelde ruimte van het bord) bepaalt de standaard (voorlopig uit tot de teamlead hem aanzet); ieder kan zelf afwijken, en
 * onder elke mail staat "Geen mails meer over dit bord". Volgers en andere leden krijgen niets.
 */
export const DEADLINE_MAILS = ["team", "aan", "uit"] as const;
export type DeadlineMail = (typeof DEADLINE_MAILS)[number];
export const DEADLINE_MAIL_TEXT: Record<DeadlineMail, { label: string; help: string }> = {
  team: { label: "Zoals je team het heeft ingesteld", help: "Voorlopig staan ze uit, tot de teamlead ze voor je team aanzet (bijvoorbeeld 3 dagen ervoor en op de dag zelf)." },
  aan: { label: "Altijd", help: "Ook als je team ze niet heeft aangezet, en voor borden in je privé-ruimte: 3 dagen ervoor en op de dag zelf." },
  uit: { label: "Nooit", help: "Je krijgt geen deadlinemails over items. Herinneringen in Homebase blijven." },
};
/** Keuzes voor "eerste mail" bij een team: 0 = alleen op de dag zelf. */
export const DEADLINE_MAIL_DAYS = [0, 1, 2, 3, 5, 7] as const;
export const daysBeforeLabel = (n: number) => (n === 0 ? "Alleen op de dag zelf" : n === 1 ? "1 dag ervoor en op de dag zelf" : `${n} dagen ervoor en op de dag zelf`);

export interface TeamMailRule {
  on: boolean;
  days: number;
}
/**
 * Borden buiten een team (je privé-ruimte), en de beginstand van elk team. Voorlopig uit: Homebase is nog niet overal
 * in gebruik, dus niemand krijgt ongevraagd mail. De teamlead zet het per team aan; "Altijd" in Instellingen kan ook.
 */
export const DEFAULT_TEAM_MAIL: TeamMailRule = { on: false, days: 3 };

export function parseDeadlineMail(v: unknown): DeadlineMail {
  return (DEADLINE_MAILS as readonly unknown[]).includes(v) ? (v as DeadlineMail) : "team";
}

export interface MailTask extends DueTask {
  databaseId: string;
  kind: "todo" | "item";
}

/**
 * Wat er vanochtend in de deadlinemail komt.
 * - Items: als de mail voor jou aan staat (eigen keuze, anders die van het team) en het bord niet stil staat: op de dag
 *   zelf en `days` dagen ervoor. Met "herinneringen per mail" aan ook de dag ervoor.
 * - To-do's: alleen met "herinneringen per mail" aan, vandaag en morgen (zoals voorheen).
 */
export function mailDue<T extends MailTask>(
  tasks: T[],
  o: { today: string; reminderEmail: boolean; deadlineMail: DeadlineMail; ruleOf: (databaseId: string) => TeamMailRule; muted: ReadonlySet<string> },
): { today: T[]; tomorrow: T[]; soon: T[] } {
  const out = { today: [] as T[], tomorrow: [] as T[], soon: [] as T[] };
  const tomorrow = addDay(o.today, 1);
  for (const t of tasks) {
    if (!t.day || t.day < o.today) continue;
    let take = false;
    if (t.kind === "todo") take = o.reminderEmail && t.day <= tomorrow;
    else if (!o.muted.has(t.databaseId) && o.deadlineMail !== "uit") {
      const rule = o.ruleOf(t.databaseId);
      if (o.deadlineMail === "aan" || rule.on) take = t.day === o.today || t.day === addDay(o.today, rule.days) || (o.reminderEmail && t.day === tomorrow);
    }
    if (!take) continue;
    (t.day === o.today ? out.today : t.day === tomorrow ? out.tomorrow : out.soon).push(t);
  }
  return out;
}

function addDay(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Vanaf dit uur (Nederlandse tijd) gaan herinneringen en overzichten de deur uit. */
export const SEND_HOUR = 8;

export interface DueTask {
  id: string;
  title: string;
  databaseTitle: string;
  day: string | null;
  time: string | null;
}

/** Welke taken een herinnering krijgen: deadline vandaag of morgen. */
export function dueForReminder<T extends DueTask>(tasks: T[], today: string, tomorrow: string): { today: T[]; tomorrow: T[] } {
  return { today: tasks.filter((t) => t.day === today), tomorrow: tasks.filter((t) => t.day === tomorrow) };
}

/** Periode van een overzichtsmail, zodat hij per dag of per week maar één keer gaat. Null = nu niet sturen. */
export function digestPeriod(digest: Digest, now: { day: string; weekday: number; hour: number }): string | null {
  if (digest === "uit" || now.hour < SEND_HOUR) return null;
  if (digest === "dagelijks") return now.weekday <= 5 ? `d:${now.day}` : null;
  return now.weekday === 1 ? `w:${now.day}` : null;
}

export interface DigestContent {
  overdue: DueTask[];
  upcoming: DueTask[];
  undated: number;
  mentions: { who: string; page: string; href: string }[];
  unread: number;
}

/** Overzicht samenstellen: te laat, binnenkort (tot en met `until`), en hoeveel taken zonder datum. */
export function digestTasks(tasks: DueTask[], today: string, until: string): Pick<DigestContent, "overdue" | "upcoming" | "undated"> {
  return {
    overdue: tasks.filter((t) => isTeLaat(t.day, today)),
    upcoming: tasks.filter((t) => t.day && t.day >= today && t.day <= until),
    undated: tasks.filter((t) => !t.day).length,
  };
}

export function isEmptyDigest(c: DigestContent): boolean {
  return !c.overdue.length && !c.upcoming.length && !c.mentions.length && !c.unread;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const dayLabel = (day: string | null, today: string) => {
  if (!day) return "";
  if (day === today) return "vandaag";
  const d = new Date(day + "T12:00");
  return d.toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "short" });
};

/** Een mail in de stijl van Homebase met lijstjes. */
export function listMail(input: {
  kicker: string;
  title: string;
  intro: string;
  sections: { title: string; items: { label: string; meta: string; href: string }[] }[];
  footer: string;
  /** Extra regels onder de knop, zoals "Geen mails meer over Campagneplanning". */
  links?: { label: string; href: string }[];
  appUrl: string;
}): { subject: string; html: string; text: string } {
  const links = (input.links ?? [])
    .map((l) => `<tr><td style="padding:2px 28px;font:400 12px/1.5 ${font}"><a href="${esc(l.href)}" style="color:#5f625c">${esc(l.label)}</a></td></tr>`)
    .join("\n");
  const sections = input.sections
    .filter((s) => s.items.length)
    .map(
      (s) => `<tr><td style="padding:18px 28px 6px;font:600 11px/1.4 ${font};letter-spacing:.06em;text-transform:uppercase;color:#5f625c">${esc(s.title)}</td></tr>
${s.items
  .map(
    (i) => `<tr><td style="padding:4px 28px"><a href="${esc(i.href)}" style="font:500 15px/1.45 ${font};color:#161616;text-decoration:none">${esc(i.label)}</a><span style="font:400 13px/1.45 ${font};color:#5f625c"> · ${esc(i.meta)}</span></td></tr>`,
  )
  .join("\n")}`,
    )
    .join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f1;padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e6eadf;border-radius:14px">
<tr><td style="padding:24px 28px 8px;font:600 11px/1.4 ${font};letter-spacing:.06em;text-transform:uppercase;color:#5f625c">${esc(input.kicker)}</td></tr>
<tr><td style="padding:0 28px;font:600 20px/1.35 ${font};color:#161616">${esc(input.title)}</td></tr>
<tr><td style="padding:10px 28px 0;font:400 15px/1.6 ${font};color:#161616">${esc(input.intro)}</td></tr>
${sections}
<tr><td style="padding:22px 28px 8px"><a href="${esc(input.appUrl)}" style="display:inline-block;padding:11px 18px;border-radius:10px;background:#568100;color:#ffffff;font:600 14px/1 ${font};text-decoration:none">Openen in Homebase</a></td></tr>
${links}
<tr><td style="padding:12px 28px 24px;font:400 12px/1.5 ${font};color:#5f625c">${esc(input.footer)} <a href="${esc(input.appUrl)}/instellingen#meldingen" style="color:#5f625c">Instellingen</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    input.title,
    "",
    input.intro,
    ...input.sections.filter((s) => s.items.length).flatMap((s) => ["", s.title.toUpperCase(), ...s.items.map((i) => `- ${i.label} (${i.meta}): ${i.href}`)]),
    ...(input.links ?? []).map((l) => `${l.label}: ${l.href}`),
    "",
    `${input.footer} Instellingen: ${input.appUrl}/instellingen#meldingen`,
  ].join("\n");
  return { subject: input.title, html, text };
}

export function reminderMail(input: {
  name: string;
  today: string;
  due: { today: (DueTask & Partial<MailTask>)[]; tomorrow: (DueTask & Partial<MailTask>)[]; soon?: (DueTask & Partial<MailTask>)[] };
  /** Borden in deze mail, voor "Geen mails meer over dit bord". */
  boards?: { id: string; title: string }[];
  appUrl: string;
  /** Afwezig (R39): de mail gaat naar de vervanger over de items van deze persoon. */
  forPerson?: { name: string; until: string };
}) {
  const soon = input.due.soon ?? [];
  const wie = input.forPerson?.name.split(" ")[0] ?? "";
  const n = input.due.today.length + input.due.tomorrow.length + soon.length;
  // Items openen in het paneel op Mijn werk; to-do's als pagina.
  const href = (t: DueTask & Partial<MailTask>) => (t.kind === "item" ? `${input.appUrl}/mijn-werk?item=${t.id}` : `${input.appUrl}/p/${t.id}`);
  const item = (t: DueTask & Partial<MailTask>) => ({ label: t.title || "Naamloos", meta: `${t.databaseTitle}${t.time ? ` · ${t.time}` : ""}`, href: href(t) });
  const later = (t: DueTask & Partial<MailTask>) => ({ ...item(t), meta: `${t.databaseTitle} · ${dayLabel(t.day, input.today)}` });
  return listMail({
    kicker: "Homebase · deadlines",
    title: input.forPerson
      ? t("afwezig.mailTitel", { wie })
      : soon.length ? (n === 1 ? "Eén deadline komt eraan" : `${n} deadlines komen eraan`) : n === 1 ? "Eén deadline vandaag of morgen" : `${n} deadlines vandaag of morgen`,
    intro: input.forPerson
      ? t("afwezig.mailIntro", { naam: input.name.split(" ")[0], wie, datum: shortDay(input.forPerson.until, input.today) })
      : `Goedemorgen ${input.name.split(" ")[0]}, dit staat op je lijst.`,
    sections: [
      { title: "Vandaag", items: input.due.today.map(item) },
      { title: "Morgen", items: input.due.tomorrow.map(item) },
      { title: "Binnenkort", items: soon.map(later) },
    ],
    links: (input.boards ?? []).map((b) => ({ label: `Geen mails meer over ${b.title || "Naamloos"}`, href: `${input.appUrl}/mail/stil/${b.id}` })),
    footer: input.forPerson ? t("afwezig.mailVoet", { wie }) : "Je krijgt deze mail omdat je eigenaar bent van deze items of herinneringen per mail aan hebt staan.",
    appUrl: input.appUrl,
  });
}

/** Mail bij een herinnering die je zelf op een notitie of taak zette (scherm Notities & taken). */
export function noteReminderMail(input: { name: string; title: string; at: string; due: string | null; href: string; appUrl: string }) {
  const time = input.at.slice(11, 16);
  return listMail({
    kicker: "Homebase · herinnering",
    title: input.title || "Naamloos",
    intro: `Hoi ${input.name.split(" ")[0]}, je vroeg om een herinnering om ${time}.`,
    sections: [{ title: "Herinnering", items: [{ label: input.title || "Naamloos", meta: input.due ? `Deadline ${input.due.slice(0, 10)}${input.due.length === 16 ? ` ${input.due.slice(11)}` : ""}` : "Zonder deadline", href: input.href }] }],
    footer: "Je krijgt deze mail omdat herinneringen per mail aan staan.",
    appUrl: input.appUrl,
  });
}

export function digestMail(input: { name: string; today: string; digest: Exclude<Digest, "uit">; content: DigestContent; appUrl: string }) {
  const c = input.content;
  const item = (t: DueTask) => ({ label: t.title || "Naamloos", meta: `${t.databaseTitle} · ${dayLabel(t.day, input.today)}`, href: `${input.appUrl}/p/${t.id}` });
  const weekly = input.digest === "wekelijks";
  const bits = [
    c.overdue.length ? `${c.overdue.length} te laat` : null,
    c.upcoming.length ? `${c.upcoming.length} ${weekly ? "deze week" : "vandaag en morgen"}` : null,
    c.unread ? `${c.unread} ongelezen ${c.unread === 1 ? "melding" : "meldingen"}` : null,
  ].filter(Boolean);
  return listMail({
    kicker: `Homebase · ${weekly ? "weekoverzicht" : "dagoverzicht"}`,
    title: weekly ? "Je week in Homebase" : "Je dag in Homebase",
    intro: `Goedemorgen ${input.name.split(" ")[0]}. ${bits.length ? bits.join(", ") + "." : "Niets dringends."}${c.undated ? ` Daarnaast ${c.undated} ${c.undated === 1 ? "taak" : "taken"} zonder datum.` : ""}`,
    sections: [
      { title: "Te laat", items: c.overdue.slice(0, 15).map(item) },
      { title: weekly ? "Deze week" : "Vandaag en morgen", items: c.upcoming.slice(0, 20).map(item) },
      { title: "Je bent genoemd", items: c.mentions.slice(0, 10).map((m) => ({ label: m.page, meta: `door ${m.who}`, href: m.href })) },
    ],
    footer: `Je krijgt deze mail omdat je ${weekly ? "het weekoverzicht" : "het dagoverzicht"} aan hebt staan.`,
    appUrl: input.appUrl,
  });
}
