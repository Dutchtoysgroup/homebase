"use client";

import { useState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { submitFormAction } from "@/app/actions";
import type { FormData as FormInfo, FormQuestion } from "@/lib/forms";
import { DateInput } from "@/components/DateInput";

/**
 * Een formulier invullen. Elke inzending wordt een nieuwe rij in de database. Zelfde vorm in de app (op de eigen
 * pagina van het formulier) en als voorbeeld in de formulierbouwer.
 */

type Answers = Record<string, unknown>;

function Field({ q, value, onChange, people }: { q: FormQuestion; value: unknown; onChange: (v: unknown) => void; people: FormInfo["people"] }) {
  const fid = `f-${q.property}`;
  switch (q.type) {
    case "title":
    case "text":
    case "place":
      return q.type === "text" ? (
        <textarea id={fid} rows={3} maxLength={5000} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} required={q.required} />
      ) : (
        <input id={fid} autoComplete="off" maxLength={300} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} required={q.required} />
      );
    case "number":
      return <input id={fid} type="number" inputMode="decimal" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} required={q.required} />;
    case "url":
      return <input id={fid} type="url" placeholder="https://" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} required={q.required} />;
    case "email":
      return <input id={fid} type="email" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} required={q.required} />;
    case "phone":
      return <input id={fid} type="tel" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} required={q.required} />;
    case "date":
      return (
        <DateInput
          id={fid}
          value={((value as { start?: string } | null)?.start ?? "").slice(0, 10)}
          onChange={(d) => onChange(d ? { start: d } : null)}
          required={q.required}
        />
      );
    case "checkbox":
      return (
        <label className="row-check">
          <input id={fid} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} /> Ja
        </label>
      );
    case "select":
    case "status":
      return (
        <div className="form-choices" role="radiogroup" aria-labelledby={`${fid}-label`}>
          {(q.options ?? []).map((o) => (
            <label key={o.id} className={"form-choice" + (value === o.id ? " active" : "")}>
              <input type="radio" name={fid} checked={value === o.id} onChange={() => onChange(o.id)} />
              <span className={`chip c-${o.color}`}>{o.name || "Naamloos"}</span>
            </label>
          ))}
        </div>
      );
    case "multiSelect": {
      const list = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div className="form-choices" role="group" aria-labelledby={`${fid}-label`}>
          {(q.options ?? []).map((o) => (
            <label key={o.id} className={"form-choice" + (list.includes(o.id) ? " active" : "")}>
              <input type="checkbox" checked={list.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...list, o.id] : list.filter((x) => x !== o.id))} />
              <span className={`chip c-${o.color}`}>{o.name || "Naamloos"}</span>
            </label>
          ))}
        </div>
      );
    }
    case "person": {
      const list = Array.isArray(value) ? (value as string[]) : [];
      return (
        <select id={fid} value={list[0] ?? ""} onChange={(e) => onChange(e.target.value ? [e.target.value] : [])} required={q.required}>
          <option value="">Kies een collega…</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      );
    }
    default:
      return null;
  }
}

export function FormFill({ form, preview }: { form: FormInfo; preview?: boolean }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <div className="form-done" role="status">
        <CheckCircle2 aria-hidden />
        <h2>Verstuurd</h2>
        <p className="muted">{form.thanks || "Bedankt! Je antwoorden zijn binnen."}</p>
        <button type="button" className="btn" onClick={() => (setAnswers({}), setDone(false))}>Nog een keer invullen</button>
      </div>
    );
  }

  return (
    <form
      className="form-fill"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await submitFormAction(form.databaseId, form.viewId, answers).catch(() => ({ ok: false as const, error: "Versturen is niet gelukt. Probeer het zo nog eens." }));
        setBusy(false);
        if (!r.ok) return setError(r.error);
        setDone(true);
      }}
    >
      {!preview && <h1 className="form-title">{form.title}</h1>}
      {form.description && <p className="form-description">{form.description}</p>}
      {form.closed && <p className="banner" role="status">Dit formulier is gesloten en neemt geen antwoorden meer aan.</p>}
      {form.questions.length === 0 && <p className="muted">Dit formulier heeft nog geen vragen.</p>}
      {form.questions.map((q) => (
        <div key={q.property} className="form-q">
          <label htmlFor={`f-${q.property}`} id={`f-${q.property}-label`} className="form-label">
            {q.label}
            {q.required && <span className="form-required" aria-label="verplicht"> *</span>}
          </label>
          {q.help && <p className="muted form-help">{q.help}</p>}
          <Field q={q} value={answers[q.property]} people={form.people} onChange={(v) => setAnswers((a) => ({ ...a, [q.property]: v }))} />
        </div>
      ))}
      {error && <p className="db-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={busy || form.closed || form.questions.length === 0}>
          <Send aria-hidden /> Versturen
        </button>
      </div>
    </form>
  );
}
