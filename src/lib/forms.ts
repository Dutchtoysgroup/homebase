import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";
import { createRow } from "./databases";
import { dbSchemaSchema } from "./db-validation";
import { FORM_TYPES, formQuestionOptions, formQuestions, type FormAudience, type FormQuestion } from "./db-model";

export type { FormQuestion };

/**
 * Formulieren (zoals Notion Forms en Monday WorkForms). Een formulier is een weergave van een database; elke
 * inzending wordt een nieuwe rij (of een nieuw item op een bord).
 *
 * - "members": iedereen die de database kan openen, ook met alleen leesrechten, mag het invullen.
 * - "everyone": iedereen met een Homebase-account. Openzetten kan alleen wie volledige toegang heeft (saveSchema).
 * - Wie invult, ziet de database daardoor niet; de rij komt binnen met de invuller als maker.
 */

export interface FormData {
  databaseId: string;
  viewId: string;
  databaseTitle: string;
  title: string;
  description: string;
  thanks: string | null;
  audience: FormAudience;
  closed: boolean;
  questions: FormQuestion[];
  /** Collega's, voor vragen van het type persoon. */
  people: { id: string; name: string }[];
  /** Jij mag het formulier aanpassen (in de database). */
  canEdit: boolean;
}

async function loadForm(user: CurrentUser, databaseId: string, viewId: string) {
  const [page] = await db
    .select({ id: pages.id, kind: pages.kind, title: pages.title, dbSchema: pages.dbSchema, deletedAt: pages.deletedAt, spaceId: pages.spaceId })
    .from(pages)
    .where(eq(pages.id, databaseId));
  if (!page || page.kind !== "database" || page.deletedAt) throw new AccessError("Dit formulier bestaat niet (meer).");
  const schema = dbSchemaSchema.parse(page.dbSchema);
  const view = schema.views.find((v) => v.id === viewId && v.type === "form");
  if (!view?.form) throw new AccessError("Dit formulier bestaat niet (meer).");

  // Toegang: lid van de database, of het formulier staat open voor iedereen in Homebase.
  const access = await getPageAccess(user, databaseId).catch(() => null);
  if (!user.active) throw new AccessError();
  if (!access && view.form.audience !== "everyone") throw new AccessError("Dit formulier is alleen voor wie het bord kan openen.");
  return { page, schema, view, form: view.form, canEdit: Boolean(access && can.edit(access.level)) };
}

export async function getForm(user: CurrentUser, databaseId: string, viewId: string): Promise<FormData> {
  const { page, schema, view, form, canEdit } = await loadForm(user, databaseId, viewId);
  const questions = formQuestions(schema, form);
  const people = questions.some((q) => q.type === "person")
    ? await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.active, true)).orderBy(asc(users.name))
    : [];
  return {
    databaseId,
    viewId: view.id,
    databaseTitle: page.title || "Naamloos bord",
    title: form.title || page.title || "Formulier",
    description: form.description,
    thanks: form.thanks ?? null,
    audience: form.audience,
    closed: Boolean(form.closed),
    questions,
    people,
    canEdit,
  };
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0);

/** Een inzending: antwoorden per veld-id (of "title"). Lege verplichte vragen geven een duidelijke fout. */
export async function submitForm(user: CurrentUser, databaseId: string, viewId: string, answers: Record<string, unknown>) {
  const { page, schema, form } = await loadForm(user, databaseId, viewId);
  if (form.closed) throw new AccessError("Dit formulier is gesloten.");
  const props: Record<string, unknown> = {};
  let title: string | undefined;
  for (const q of form.questions) {
    const value = answers[q.property];
    const p = q.property === "title" ? null : schema.properties.find((x) => x.id === q.property);
    if (q.property !== "title" && (!p || !FORM_TYPES.has(p.type))) continue;
    if (q.required && isEmpty(typeof value === "string" ? value.trim() : value)) {
      throw new AccessError(`Vul "${q.label || p?.name || "Naam"}" in.`);
    }
    if (isEmpty(value)) continue;
    if (q.property === "title") title = String(value).trim().slice(0, 300);
    else {
      // Alleen keuzes die het formulier toont (een keuze kan per vraag verborgen zijn).
      const allowed = p && q.options?.length ? formQuestionOptions(p, q.options) : undefined;
      if (allowed) {
        const ok = new Set(allowed.map((o) => o.id));
        const picked = Array.isArray(value) ? value : [value];
        if (picked.some((v) => typeof v !== "string" || !ok.has(v))) throw new AccessError(`Kies bij "${q.label || p!.name}" uit de keuzes van het formulier.`);
      }
      props[q.property] = value;
    }
  }
  // Op een bord: de groep waarin inzendingen binnenkomen.
  const groupProp = schema.board ? schema.properties.find((x) => x.id === schema.board!.groupProperty) : undefined;
  if (form.group && groupProp?.options?.some((o) => o.id === form.group)) props[groupProp.id] = form.group;
  const when = new Date().toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short" });
  const row = await createRow(user, databaseId, { title: title ?? `${form.title || "Inzending"} van ${user.name} (${when})`, props }, { spaceId: page.spaceId });
  return { id: row.id };
}
