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
    overdue: tasks.filter((t) => t.day && t.day < today),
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
  appUrl: string;
}): { subject: string; html: string; text: string } {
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
<tr><td style="padding:12px 28px 24px;font:400 12px/1.5 ${font};color:#5f625c">${esc(input.footer)} <a href="${esc(input.appUrl)}/instellingen#meldingen" style="color:#5f625c">Instellingen</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    input.title,
    "",
    input.intro,
    ...input.sections.filter((s) => s.items.length).flatMap((s) => ["", s.title.toUpperCase(), ...s.items.map((i) => `- ${i.label} (${i.meta}): ${i.href}`)]),
    "",
    `${input.footer} Instellingen: ${input.appUrl}/instellingen#meldingen`,
  ].join("\n");
  return { subject: input.title, html, text };
}

export function reminderMail(input: { name: string; today: string; due: { today: DueTask[]; tomorrow: DueTask[] }; appUrl: string }) {
  const n = input.due.today.length + input.due.tomorrow.length;
  const item = (t: DueTask) => ({ label: t.title || "Naamloos", meta: `${t.databaseTitle}${t.time ? ` · ${t.time}` : ""}`, href: `${input.appUrl}/p/${t.id}` });
  return listMail({
    kicker: "Homebase · herinnering",
    title: n === 1 ? "Eén deadline vandaag of morgen" : `${n} deadlines vandaag of morgen`,
    intro: `Goedemorgen ${input.name.split(" ")[0]}, dit staat op je lijst.`,
    sections: [
      { title: "Vandaag", items: input.due.today.map(item) },
      { title: "Morgen", items: input.due.tomorrow.map(item) },
    ],
    footer: "Je krijgt deze mail omdat herinneringen per mail aan staan.",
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
