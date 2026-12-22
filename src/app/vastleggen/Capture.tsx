"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { ItemPicker } from "@/components/ItemPicker";
import { t } from "@/lib/teksten";
import { desktop } from "@/lib/desktop-client";
import { pastedFiles } from "@/lib/comment-format";
import { captureAction } from "./actions";

/** Het losse vastlegvenster van de desktop-app (`?venster=1`); dat sluit zichzelf na Annuleren of Bewaren. */
const inVenster = () => new URLSearchParams(location.search).get("venster") === "1";

/** `item`: het item dat open stond (BO-10), dan staat "Bij een item" al klaar. `terug`: waar Annuleren heen gaat. */
export function Capture({ item: start, terug }: { item?: { id: string; title: string }; terug?: string } = {}) {
  const [target, setTarget] = useState<"note" | "todo" | "item">(start ? "item" : "note");
  const [item, setItem] = useState<{ id: string; title: string } | undefined>(start);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const choose = (f?: File) => {
    if (!f) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(f.type) || f.size > 10 * 1024 * 1024) return setMessage(t("snel.beeldFout"));
    setMessage(""); setFile(f);
  };
  const cancel = () => {
    if (busy || (!saved && (text || file) && !confirm(t("snel.weg")))) return;
    if (desktop() && inVenster()) window.close();
    else location.assign(terug ?? "/mijn-werk");
  };
  const save = async () => {
    if (busy || (!text.trim() && !file) || (target === "item" && !item)) return;
    const form = new FormData();
    form.set("text", text);
    form.set("target", target);
    if (target === "item" && item) form.set("itemId", item.id);
    if (file) form.set("file", file);
    setBusy(true);
    try {
      const result = await captureAction(form);
      if (!result.ok) { setMessage(result.error); return; }
      setMessage(result.warning || result.saved || t("snel.klaar"));
      setSaved(result.url);
      if (!result.warning && desktop() && inVenster()) window.close();
    } catch { setMessage(t("snel.fout")); }
    finally { setBusy(false); }
  };
  return <main className="hb-capture" onPaste={e => {
    const f = pastedFiles(e.clipboardData)[0];
    if (f && !busy && !saved) { e.preventDefault(); choose(f); }
  }} onKeyDown={e => {
    if (e.key === "Escape") cancel();
    // Enter bewaart, Shift+Enter is een nieuwe regel (NT-2). Ctrl/Cmd+Enter bewaart overal, ook buiten het tekstvak.
    const inText = e.target instanceof HTMLTextAreaElement;
    if (e.key === "Enter" && !e.nativeEvent.isComposing && !saved && ((inText && !e.shiftKey && !e.altKey) || e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
  }}>
    <h1>{t("snel.titel")}</h1>
    {saved ? <>
      <p role="status">{message}</p>
      <div className="hb-capture-line">
        <Link href={saved} className="btn primary">{t("snel.open")}</Link>
        <button className="btn ghost" onClick={cancel}>{t("snel.sluit")}</button>
      </div>
    </> : <fieldset disabled={busy} className="pop-form">
      <div className="hb-capture-line">
        {(["note", "todo", "item"] as const).map(k => <button key={k} type="button" className={target === k ? "btn primary small" : "btn small"} aria-pressed={target === k}
          onClick={() => { setTarget(k); setMessage(""); }}>{t(`snel.${k}`)}</button>)}
      </div>
      <textarea className="pop-input" rows={5} autoFocus maxLength={5000} value={text} onChange={e => setText(e.target.value)}
        placeholder={t("snel.plak")} aria-label={t("snel.plak")} aria-describedby="hb-capture-uitleg" />
      <p id="hb-capture-uitleg" className="muted hb-capture-hint">{t("invoer.vastleggenUitleg")}</p>
      <div className="hb-capture-line">
        {file ? <>
          {preview && <img alt={t("snel.screenshot")} src={preview} />}
          <button type="button" className="btn ghost small" onClick={() => setFile(undefined)}>{t("snel.verwijder")}</button>
        </> : <input type="file" aria-label={t("snel.screenshot")} accept="image/png,image/jpeg,image/webp" onChange={e => choose(e.target.files?.[0])} />}
      </div>
      {target === "item" && <>
        <strong>{t("snel.zichtbaar")}</strong>
        {item ? <button className="btn" onClick={() => setItem(undefined)}>{item.title} · {t("snel.wijzig")}</button> :
          <ItemPicker onPick={setItem} />}
      </>}
      {message && <p role="alert">{message}</p>}
      <div className="hb-capture-line">
        <button type="button" className="btn primary" disabled={busy || (!text.trim() && !file) || (target === "item" && !item)}
          onClick={save}>{t(busy ? "updates.bezig" : target === "item" ? "snel.plaats" : "snel.bewaar")}</button>
        <button type="button" className="btn ghost" onClick={cancel}>{t("updates.annuleren")}</button>
      </div>
    </fieldset>}
  </main>;
}
