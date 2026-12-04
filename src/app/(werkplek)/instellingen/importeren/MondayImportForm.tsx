"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import type { ColumnPlan, ImportType } from "@/lib/monday-import-model";
import { t, type TekstKey } from "@/lib/teksten";

/** Import uit Monday (R3): eerst het bestand bekijken, dan per kolom de soort kiezen en starten. */

const TYPES: ImportType[] = ["text", "status", "select", "multiSelect", "person", "date", "number", "files", "url", "email", "phone", "checkbox", "skip"];

interface Preview {
  title: string;
  groups: number;
  items: number;
  subitems: number;
  updates: number;
  files: number;
  columns: ColumnPlan[];
  subColumns: ColumnPlan[];
  unknownPeople: string[];
}

async function send(form: FormData): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/import/monday", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: (data as { error?: string }).error ?? t("monday.fout") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: t("monday.fout") };
  }
}

function ColumnTable({ label, columns, onChange }: { label: string; columns: ColumnPlan[]; onChange: (index: number, type: ImportType) => void }) {
  if (!columns.length) return null;
  return (
    <table className="monday-cols">
      <caption>{label}</caption>
      <thead>
        <tr>
          <th scope="col">{t("monday.kolom")}</th>
          <th scope="col">{t("monday.soort")}</th>
          <th scope="col">{t("monday.voorbeeld")}</th>
        </tr>
      </thead>
      <tbody>
        {columns.map((c) => (
          <tr key={c.index} className={c.type === "skip" ? "is-skip" : ""}>
            <td>{c.name}</td>
            <td>
              <select aria-label={`${c.name}: ${t("monday.soort")}`} value={c.type} onChange={(e) => onChange(c.index, e.target.value as ImportType)}>
                {TYPES.map((x) => <option key={x} value={x}>{t(`monday.soort.${x}` as TekstKey)}</option>)}
              </select>
            </td>
            <td className="muted">{c.samples.join(" · ")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function MondayImportForm({ targets }: { targets: { id: string; label: string }[] }) {
  const router = useRouter();
  const [excel, setExcel] = useState<File | null>(null);
  const [zip, setZip] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const look = async (file: File) => {
    setExcel(file);
    setPreview(null);
    setError(null);
    setBusy(true);
    const form = new FormData();
    form.set("excel", file);
    form.set("stap", "voorbeeld");
    const r = await send(form);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    const p = r.data as Preview;
    setPreview(p);
    setTitle(p.title);
  };

  const start = async () => {
    if (!excel || !preview) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("excel", excel);
    if (zip) form.set("attachments", zip);
    form.set("targetSpaceId", target);
    form.set("title", title);
    form.set("columns", JSON.stringify(preview.columns.map(({ index, type }) => ({ index, type }))));
    form.set("subColumns", JSON.stringify(preview.subColumns.map(({ index, type }) => ({ index, type }))));
    const r = await send(form);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.push(`/instellingen/importeren?taak=${(r.data as { jobId: string }).jobId}`);
    router.refresh();
  };

  const setType = (key: "columns" | "subColumns") => (index: number, type: ImportType) =>
    setPreview((p) => (p ? { ...p, [key]: p[key].map((c) => (c.index === index ? { ...c, type } : c)) } : p));

  return (
    <section className="monday-import">
      <h2><FileSpreadsheet className="inline-icon" aria-hidden /> {t("monday.titel")}</h2>
      <p className="muted">{t("monday.uitleg")}</p>
      <ol className="import-steps panel-card">
        <li>{t("monday.stap1")}</li>
        <li>{t("monday.stap2")}</li>
        <li>{t("monday.stap3")}</li>
      </ol>
      <div className="import-form panel-card">
        <label>
          {t("monday.excel")}
          <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => e.target.files?.[0] && void look(e.target.files[0])} />
        </label>
        {busy && !preview && <p className="muted" role="status">{t("monday.bezig")}</p>}
        {preview && (
          <>
            <p role="status"><strong>{preview.title}</strong>: {t("monday.samenvatting", { items: preview.items, subitems: preview.subitems, groepen: preview.groups, bestanden: preview.files, updates: preview.updates })}</p>
            {preview.unknownPeople.length > 0 && <p className="db-error">{t("monday.onbekend", { namen: preview.unknownPeople.join(", ") })}</p>}
            <label>
              {t("monday.naam")}
              <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} autoComplete="off" data-1p-ignore data-lpignore="true" />
            </label>
            <label>
              {t("monday.waar")}
              <select value={target} onChange={(e) => setTarget(e.target.value)}>
                {targets.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
            <ColumnTable label={t("monday.kolommen")} columns={preview.columns} onChange={setType("columns")} />
            <ColumnTable label={t("monday.subkolommen")} columns={preview.subColumns} onChange={setType("subColumns")} />
            {preview.files > 0 && (
              <label>
                {t("monday.zip")}
                <input type="file" accept=".zip,application/zip" onChange={(e) => setZip(e.target.files?.[0] ?? null)} />
              </label>
            )}
          </>
        )}
        {error && <p className="db-error" role="alert">{error}</p>}
        {preview && (
          <button type="button" className="btn primary" disabled={busy || !target} onClick={() => void start()}>
            <Upload aria-hidden /> {t("monday.starten")}
          </button>
        )}
      </div>
    </section>
  );
}
