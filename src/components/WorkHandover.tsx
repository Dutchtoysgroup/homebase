"use client";

import { useState } from "react";
import { AlertTriangle, ArrowRightLeft } from "lucide-react";
import { offboardingPreviewAction, transferAllWorkAction } from "@/app/actions";
import type { OffboardingPreview } from "@/lib/offboarding";
import { t } from "@/lib/teksten";

/**
 * R37: één scherm "Werk overdragen". Kies wie vertrekt; dan zie je wat er overgaat (open items, automatiseringen,
 * borden) en wat privé blijft. Kies een opvolger en draag alles in één keer over. Voor beheerders over alle
 * teamruimtes (met de keuze om de privé-ruimte te verhuizen en het account uit te zetten); voor een teamlead
 * binnen de eigen ruimte (`spaceId`).
 */
export function WorkHandover({ people, spaceId, privateTargets = [] }: { people: { id: string; name: string; active?: boolean }[]; spaceId?: string; privateTargets?: { id: string; name: string }[] }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [preview, setPreview] = useState<OffboardingPreview | null>(null);
  const [parts, setParts] = useState({ items: true, automations: true, boards: true });
  const [moveTo, setMoveTo] = useState<string>("");
  const [deactivate, setDeactivate] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string[] | null>(null);

  const pick = async (id: string) => {
    setFrom(id);
    setPreview(null);
    setDone(null);
    setError(null);
    setConfirm(false);
    if (!id) return;
    if (to === id) setTo("");
    const r = await offboardingPreviewAction(id, spaceId);
    if (r.ok) setPreview(r.preview);
    else setError(r.error);
  };

  const submit = async () => {
    if (!confirm) return setConfirm(true);
    setBusy(true);
    setError(null);
    const r = await transferAllWorkAction({ fromUserId: from, toUserId: to, spaceId, ...parts, privatePagesTo: moveTo || null, deactivate }).finally(() => setBusy(false));
    setConfirm(false);
    if (!r.ok) return setError(r.error);
    setDone(r.lines);
    const again = await offboardingPreviewAction(from, spaceId);
    if (again.ok) setPreview(again.preview);
  };

  const nothing = preview && !preview.openItems && !preview.automations.length && !preview.boards.length && !preview.privatePages;
  return (
    <div className="handover">
      <div className="row">
        <label className="handover-field">
          <span>{t("overdragen.wie")}</span>
          <select value={from} onChange={(e) => void pick(e.target.value)}>
            <option value="">{t("overdragen.kies")}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active === false ? " (account uit)" : ""}</option>)}
          </select>
        </label>
        <label className="handover-field">
          <span>{t("overdragen.opvolger")}</span>
          <select value={to} onChange={(e) => { setTo(e.target.value); setConfirm(false); }} disabled={!from}>
            <option value="">{t("overdragen.kies")}</option>
            {people.filter((p) => p.id !== from && p.active !== false).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>

      {preview && (
        <div className="handover-preview">
          <p className="muted">{preview.spaces.length > 4 ? t("overdragen.binnenAlle", { n: preview.spaces.length }) : t("overdragen.binnen", { ruimtes: preview.spaces.map((s) => s.name).join(", ") })}</p>
          {nothing && <p>{t("overdragen.niets", { naam: preview.person.name })}</p>}
          <ul className="handover-parts">
            <Part checked={parts.items} onChange={(v) => setParts({ ...parts, items: v })} disabled={!preview.openItems}>
              {t("overdragen.items", { n: preview.openItems })}
            </Part>
            <Part checked={parts.automations} onChange={(v) => setParts({ ...parts, automations: v })} disabled={!preview.automations.length}>
              {t("overdragen.automatiseringen", { n: preview.automations.length })}
              {preview.automations.length > 0 && <span className="muted"> · {preview.automations.slice(0, 4).map((a) => `${a.name} (${a.boardTitle})`).join(", ")}{preview.automations.length > 4 ? " …" : ""}</span>}
            </Part>
            <Part checked={parts.boards} onChange={(v) => setParts({ ...parts, boards: v })} disabled={!preview.boards.length}>
              {t("overdragen.borden", { n: preview.boards.length })}
              {preview.boards.length > 0 && <span className="muted"> · {preview.boards.slice(0, 4).map((b) => b.title).join(", ")}{preview.boards.length > 4 ? " …" : ""}</span>}
            </Part>
          </ul>
          {preview.privateReminders > 0 && (
            <p className="handover-warn">
              <AlertTriangle aria-hidden /> {t("overdragen.herinneringen", { n: preview.privateReminders })}
            </p>
          )}
          {preview.privatePages !== null && (
            <div className="handover-admin">
              <label className="handover-field">
                <span>{t("overdragen.priveRuimte", { n: preview.privatePages })}</span>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} disabled={!preview.privatePages}>
                  <option value="">{t("overdragen.priveBlijft")}</option>
                  {privateTargets.map((s) => <option key={s.id} value={s.id}>{t("overdragen.naar", { ruimte: s.name })}</option>)}
                </select>
              </label>
              <p className="muted small">{t("overdragen.priveUitleg")}</p>
              <label className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={deactivate} onChange={(e) => setDeactivate(e.target.checked)} disabled={!preview.person.active} />
                {preview.person.active ? t("overdragen.uitzetten") : t("overdragen.staatUit")}
              </label>
            </div>
          )}
          <div className="row">
            <button type="button" className={"btn " + (confirm ? "danger" : "primary")} disabled={!to || busy} onClick={() => void submit()}>
              <ArrowRightLeft aria-hidden /> {confirm ? t("overdragen.zeker") : t("overdragen.knop")}
            </button>
            {confirm && <button type="button" className="btn ghost" onClick={() => setConfirm(false)}>{t("borden.annuleren")}</button>}
          </div>
        </div>
      )}
      {error && <div className="banner error" role="alert">{error}</div>}
      {done && (
        <div className="banner admin" role="status">
          <ul className="handover-done">{done.map((l) => <li key={l}>{l}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function Part({ checked, onChange, disabled, children }: { checked: boolean; onChange: (v: boolean) => void; disabled: boolean; children: React.ReactNode }) {
  return (
    <li>
      <label className={disabled ? "muted" : undefined}>
        <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> <span>{children}</span>
      </label>
    </li>
  );
}
