"use client";

import { useEffect, useState } from "react";
import { quickSearch } from "@/app/actions";
import { compareDocumentsAction, reviewProductAction } from "@/app/product-check";
import type { ProductCheck } from "@/lib/product-check";
import { t } from "@/lib/teksten";

type Doc = { id: string; title: string };
type Verdict = ProductCheck["conflicts"][number]["verdict"];

function SourcePicker({ label, doc, otherId, onPick, busy }: {
  label: string; doc?: Doc; otherId?: string; onPick: (doc?: Doc) => void; busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Awaited<ReturnType<typeof quickSearch>>>();
  useEffect(() => {
    if (!query.trim() || doc) return;
    let active = true;
    const timer = setTimeout(() => {
      quickSearch(query).then(list => {
        if (active) setHits(list.filter(h => h.type !== "board" && h.type !== "database" && h.id !== otherId));
      }).catch(() => { if (active) setHits([]); });
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [query, doc, otherId]);

  return <fieldset>
    <legend>{label}</legend>
    {doc ? <><b>{doc.title}</b><button type="button" className="btn small ghost" disabled={busy}
      onClick={() => { setQuery(""); setHits(undefined); onPick(); }}>{t("product.andere")}</button></> : <>
      <input className="pop-input" aria-label={label} maxLength={200} value={query} placeholder={t("product.zoek")}
        onChange={e => { setQuery(e.target.value); setHits(undefined); }} />
      {query.trim() && (hits?.length ? hits.map(h => <button key={h.id} type="button" className="menu-item product-hit" onClick={() => onPick(h)}>
        {h.title}<small>{h.spaceName}</small>
      </button>) : <small className="muted">{t(hits ? "product.leeg" : "hulpmiddel.bezig")}</small>)}
    </>}
  </fieldset>;
}

export default function ProductChecker() {
  const [left, setLeft] = useState<Doc>();
  const [right, setRight] = useState<Doc>();
  const [check, setCheck] = useState<ProductCheck>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clear = () => { setCheck(undefined); setError(""); };

  async function compare() {
    if (!left || !right) return;
    clear(); setBusy(true);
    try { setCheck(await compareDocumentsAction({ leftId: left.id, rightId: right.id })); }
    catch { setError(t("product.kies")); }
    finally { setBusy(false); }
  }
  async function review(fingerprint: string, verdict: Verdict) {
    if (!check) return;
    setError(""); setBusy(true);
    try {
      await reviewProductAction({ leftId: check.left.id, rightId: check.right.id, fingerprint, verdict });
      setCheck({ ...check, conflicts: check.conflicts.map(c => c.fingerprint === fingerprint ? { ...c, verdict } : c) });
    } catch { setError(t("product.gewijzigd")); }
    finally { setBusy(false); }
  }
  return <div className="pop-form product-check" aria-busy={busy}>
    <p className="pop-note muted">{t("product.uitleg")}</p>
    <div className="tool-pair">
      <SourcePicker label={t("product.eerste")} doc={left} otherId={right?.id} busy={busy} onPick={d => { clear(); setLeft(d); }} />
      <SourcePicker label={t("product.tweede")} doc={right} otherId={left?.id} busy={busy} onPick={d => { clear(); setRight(d); }} />
    </div>
    <button className="btn primary" type="button" disabled={busy || !left || !right} onClick={compare}>{t("product.vergelijk")}</button>
    {error && <span role="alert">{error}</span>}
    {check && <>
      <p role="status">{t("product.aantal", { links: check.left.count, rechts: check.right.count, aantal: check.conflicts.length })}</p>
      <small className="muted">{t(check.conflicts.length ? "product.oordeel" : "product.geen")}</small>
      {check.conflicts.map(c => <fieldset key={c.fingerprint}>
        <legend>{c.attribute}</legend>
        <div className="tool-pair">
          {(["left", "right"] as const).map(side => <div key={side}>
            <strong>{c[side].literal}</strong>
            <p>{c[side].quote}</p>
            <a href={check[side].url} target="_blank" rel="noopener noreferrer">{check[side].title} ↗</a>
          </div>)}
        </div>
        <label>{t("product.beoordeling")}
          <select className="pop-input" value={c.verdict ?? ""} disabled={busy || !check.canReview}
            onChange={e => review(c.fingerprint, (e.target.value || null) as Verdict)}>
            <option value="">{t("product.open")}</option>
            <option value="error">{t("product.fout")}</option>
            <option value="rounding">{t("product.afronding")}</option>
            <option value="variant">{t("product.variant")}</option>
          </select>
        </label>
      </fieldset>)}
    </>}
  </div>;
}
