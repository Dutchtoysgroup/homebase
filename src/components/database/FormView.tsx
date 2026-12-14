"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, ExternalLink, Plus, Trash2 } from "lucide-react";
import {
  FORM_AUDIENCE_LABELS,
  FORM_AUDIENCES,
  FORM_TYPES,
  formQuestions,
  type DbSchema,
  type FormAudience,
  type FormConfig,
  type Option,
  type View,
} from "@/lib/db-model";
import type { FormData as FormInfo } from "@/lib/forms";
import { t } from "@/lib/teksten";
import { FormFill } from "@/components/FormFill";
import { showToast } from "@/components/Toast";
import type { ViewProps } from "./views";
import { useDbExt } from "./context";

/**
 * Formulierbouwer (de weergave "Formulier" van een database): vragen kiezen uit de velden, verplicht maken, de tekst
 * erboven en wie hem mag invullen. Rechts (of eronder) een voorbeeld dat ook echt werkt.
 */

/** Een nieuw formulier: de naam en de eerste paar invulbare velden. */
export function defaultForm(schema: DbSchema, title: string): FormConfig {
  const fields = schema.properties.filter((p) => FORM_TYPES.has(p.type) && p.level !== "subitem" && !(schema.board && p.id === schema.board.groupProperty)).slice(0, 4);
  return {
    title,
    description: "",
    audience: "members",
    questions: [{ property: "title", required: true }, ...fields.map((p) => ({ property: p.id, required: false }))],
  };
}

export function FormView({ api, schema, view, people, canManage, databaseTitle }: ViewProps & { canManage: boolean; databaseTitle: string }) {
  const { databaseId, schemaEditable } = useDbExt();
  const form: FormConfig = view.form ?? defaultForm(schema, databaseTitle);
  const [copied, setCopied] = useState(false);
  const save = (patch: Partial<FormConfig>) =>
    api.saveSchema({ ...schema, views: schema.views.map((v: View) => (v.id === view.id ? { ...v, form: { ...form, ...patch } } : v)) });

  const nameOf = (property: string) => (property === "title" ? "Naam" : schema.properties.find((p) => p.id === property)?.name ?? "Onbekende kolom");
  const used = new Set(form.questions.map((q) => q.property));
  const available = [
    ...(used.has("title") ? [] : [{ id: "title", name: "Naam" }]),
    ...schema.properties.filter((p) => FORM_TYPES.has(p.type) && !used.has(p.id)),
  ];
  const setQuestions = (questions: FormConfig["questions"]) => save({ questions });
  const link = typeof window === "undefined" ? "" : `${window.location.origin}/formulier/${databaseId}/${view.id}`;

  const previewInfo: FormInfo = {
    databaseId,
    viewId: view.id,
    databaseTitle,
    title: form.title || databaseTitle,
    description: form.description,
    thanks: form.thanks ?? null,
    audience: form.audience,
    closed: Boolean(form.closed),
    people,
    canEdit: true,
    questions: formQuestions(schema, form),
  };
  const groupProp = schema.board ? schema.properties.find((p) => p.id === schema.board!.groupProperty) : undefined;

  return (
    <div className="form-view">
      {schemaEditable && (
        <section className="form-builder" aria-label="Formulier instellen">
          <div className="form-link">
            <input readOnly value={link} aria-label="Link naar het formulier" onFocus={(e) => e.target.select()} />
            <button
              type="button"
              className="btn small"
              onClick={() => {
                void navigator.clipboard.writeText(link).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              <Copy aria-hidden /> {copied ? "Gekopieerd" : "Kopiëren"}
            </button>
            <a className="btn ghost small" href={link} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden /> Openen
            </a>
          </div>

          <label>
            Titel
            <input defaultValue={form.title} maxLength={200} onBlur={(e) => e.target.value !== form.title && save({ title: e.target.value })} />
          </label>
          <label>
            Uitleg bovenaan
            <textarea rows={2} defaultValue={form.description} maxLength={2000} onBlur={(e) => e.target.value !== form.description && save({ description: e.target.value })} />
          </label>

          <fieldset className="form-questions">
            <legend>Vragen</legend>
            {form.questions.map((q, i) => (
              <div key={q.property} className="form-question-row">
                <div className="grow">
                  <input
                    className="form-q-label"
                    defaultValue={q.label ?? ""}
                    placeholder={nameOf(q.property)}
                    aria-label={`Vraag voor ${nameOf(q.property)}`}
                    maxLength={200}
                    onBlur={(e) => (e.target.value || undefined) !== q.label && setQuestions(form.questions.map((x, j) => (j === i ? { ...x, label: e.target.value || undefined } : x)))}
                  />
                  <span className="muted form-q-field">Veld: {nameOf(q.property)}</span>
                </div>
                <OptionsChooser
                  options={schema.properties.find((p) => p.id === q.property)?.options}
                  chosen={q.options}
                  onChange={(options) => setQuestions(form.questions.map((x, j) => (j === i ? { ...x, options } : x)))}
                />
                <label className="row-check">
                  <input type="checkbox" checked={q.required} onChange={(e) => setQuestions(form.questions.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)))} />
                  Verplicht
                </label>
                <button type="button" className="icon-btn" aria-label="Omhoog" disabled={i === 0} onClick={() => { const n = [...form.questions]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setQuestions(n); }}><ArrowUp aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label="Omlaag" disabled={i === form.questions.length - 1} onClick={() => { const n = [...form.questions]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setQuestions(n); }}><ArrowDown aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label={`${nameOf(q.property)} weghalen`} onClick={() => setQuestions(form.questions.filter((_, j) => j !== i))}><Trash2 aria-hidden /></button>
              </div>
            ))}
            {available.length > 0 && (
              <label className="form-add-q">
                <Plus aria-hidden />
                <select value="" aria-label="Vraag toevoegen" onChange={(e) => e.target.value && setQuestions([...form.questions, { property: e.target.value, required: false }])}>
                  <option value="">Vraag toevoegen…</option>
                  {available.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
            {available.length === 0 && form.questions.length < 2 && <p className="muted">Voeg kolommen toe aan het bord om er vragen van te maken.</p>}
          </fieldset>

          <div className="row form-settings">
            <label>
              Wie mag invullen
              <select
                value={form.audience}
                onChange={(e) => {
                  const audience = e.target.value as FormAudience;
                  if (audience === "everyone" && !canManage) return showToast("Alleen iemand met volledige toegang kan het formulier voor iedereen openzetten.", { error: true });
                  save({ audience });
                }}
              >
                {FORM_AUDIENCES.map((a) => (
                  <option key={a} value={a} disabled={a === "everyone" && !canManage && form.audience !== "everyone"}>{FORM_AUDIENCE_LABELS[a]}</option>
                ))}
              </select>
            </label>
            {groupProp?.options && (
              <label>
                {t("formulier.groep")}
                <select value={form.group ?? ""} onChange={(e) => save({ group: e.target.value || undefined })}>
                  <option value="">{t("formulier.groepStandaard")}</option>
                  {groupProp.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
            )}
            <label className="row-check">
              <input type="checkbox" checked={!form.closed} onChange={(e) => save({ closed: !e.target.checked })} />
              Neemt antwoorden aan
            </label>
          </div>
          <label>
            Tekst na versturen
            <input defaultValue={form.thanks ?? ""} placeholder="Bedankt! Je antwoorden zijn binnen." maxLength={500} onBlur={(e) => (e.target.value || undefined) !== form.thanks && save({ thanks: e.target.value || undefined })} />
          </label>
        </section>
      )}
      <section className="form-preview" aria-label="Voorbeeld van het formulier">
        {schemaEditable && <p className="muted form-preview-label">Voorbeeld (versturen maakt echt een item aan)</p>}
        <h2 className="form-title">{previewInfo.title}</h2>
        <FormFill form={previewInfo} preview />
      </section>
    </div>
  );
}

/** Keuzes van een vraag aan- en uitzetten (bijvoorbeeld "Afgerond" niet in een aanvraagformulier). */
function OptionsChooser({ options, chosen, onChange }: { options: Option[] | undefined; chosen: string[] | undefined; onChange: (ids: string[] | undefined) => void }) {
  if (!options?.length) return null;
  const on = new Set(chosen?.length ? chosen.filter((id) => options.some((o) => o.id === id)) : options.map((o) => o.id));
  const label = on.size === options.length ? t("formulier.keuzesAlle") : t("formulier.keuzes", { aantal: on.size, totaal: options.length });
  return (
    <details className="form-q-options">
      <summary className="btn ghost small">{label}</summary>
      <fieldset>
        <legend className="muted">{t("formulier.keuzesUitleg")}</legend>
        {options.map((o) => (
          <label key={o.id} className="row-check">
            <input
              type="checkbox"
              checked={on.has(o.id)}
              onChange={(e) => {
                const next = new Set(on);
                if (e.target.checked) next.add(o.id);
                else next.delete(o.id);
                if (!next.size) return showToast(t("formulier.keuzeMinstensEen"), { error: true });
                // Alles aan = geen beperking, zodat een keuze die later bijkomt vanzelf meedoet.
                onChange(next.size === options.length ? undefined : options.filter((x) => next.has(x.id)).map((x) => x.id));
              }}
            />
            {o.name}
          </label>
        ))}
      </fieldset>
    </details>
  );
}
