"use client";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { ItemPicker } from "@/components/ItemPicker";
import { t } from "@/lib/teksten";
import { desktop } from "@/lib/desktop-client";
import { pastedFiles } from "@/lib/comment-format";
import { Chips, ChipsGelezen, useInvoer } from "@/components/Invoerregel";
import { captureOpties } from "@/lib/capture-model";
import { vandaag } from "@/lib/datum";
import { wordtTekst } from "@/lib/invoer-tekst";
import { EenRegelBalk, EenRegelLijst, useEenRegel, useRegelBron } from "@/components/EenRegel";
import { bordVan, isEenRegel, zonderPlek } from "@/lib/een-regel-model";
import { captureAction, undoCaptureAction } from "./actions";

/** Het losse vastlegvenster van de desktop-app (`?venster=1`); dat sluit zichzelf na Annuleren of Bewaren. */
const inVenster = () => new URLSearchParams(location.search).get("venster") === "1";

/** `item`: het item dat open stond (BO-10), dan staat "Bij een item" al klaar. `terug`: waar Annuleren heen gaat. */
export function Capture({ item: start, terug, eenRegel = false }: { item?: { id: string; title: string }; terug?: string; /** Labs-flag een-regel: # voor een bord en @ voor een collega. */ eenRegel?: boolean; /** Tekst om mee te beginnen: gedeeld vanuit een ander programma, of al getypt bij "+" op de telefoon. */ tekst?: string } = {}) {
  const [target, setTarget] = useState<"note" | "todo" | "item">(start ? "item" : "note");
  const [item, setItem] = useState<{ id: string; title: string } | undefined>(start);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState<{ url: string; id: string; soort: "note" | "todo" | "update" | "item" } | null>(null);
  // De eerste regel leest mee (F5): een dag maakt er een to-do van, ook als je Notitie koos. Een update blijft tekst.
  const dag = vandaag();
  const veld = useRef<HTMLTextAreaElement>(null);
  const stand = useRegelBron(eenRegel);
  const { laad } = stand;
  useEffect(laad, [laad]);
  const invoer = useInvoer({ vandaag: dag }, stand.opties(captureOpties(target === "todo" ? "todo" : "note")));
  const eerste = text.split("\n")[0]!;
  const { typ } = invoer;
  const type = (value: string) => { setText(value); typ(value.split("\n")[0]!); };
  // Een keuze uit de lijst bij # of @ komt in de eerste regel; de cursor staat daarna erachter.
  const naar = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (naar.current === null) return;
    veld.current?.focus();
    veld.current?.setSelectionRange(naar.current, naar.current);
    naar.current = null;
  }, [text]);
  const er = useEenRegel({
    stand, invoer, vandaag: dag, el: () => veld.current,
    zetTekst: (regel, cursor) => {
      naar.current = cursor;
      type(regel + text.slice(eerste.length));
    },
  });
  const regelAan = eenRegel && target !== "item";
  const plek = regelAan && isEenRegel(er.regel);
  const bord = plek ? bordVan(er.regel, er.bron) : null;
  // Een notitie zonder dag blijft zoals je hem typt, dus dan ook geen chips.
  const chips = target !== "item" && invoer.regel.stukken.length > 0 && (target === "todo" || invoer.regel.dag !== null);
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
    if (busy || (!text.trim() && !file) || (target === "item" && !item) || (plek && !er.mag())) return;
    const form = new FormData();
    form.set("text", plek ? zonderPlek(eerste, er.regel.stukken) + text.slice(eerste.length) : text);
    if (bord) {
      form.set("boardId", bord.id);
      for (const id of er.regel.personen) form.append("assignees", id);
    }
    form.set("target", target);
    if (target === "item" && item) form.set("itemId", item.id);
    if (file) form.set("file", file);
    if (invoer.weg.length) form.set("letterlijk", JSON.stringify(invoer.weg.map((w) => w.tekst)));
    setBusy(true);
    try {
      const result = await captureAction(form);
      if (!result.ok) { setMessage(result.error); return; }
      setMessage(result.warning || result.saved);
      setSaved({ url: result.url, id: result.id, soort: result.soort });
      if (!result.warning && desktop() && inVenster()) window.close();
    } catch { setMessage(t("snel.fout")); }
    finally { setBusy(false); }
  };
  /** Net bewaard en toch niet: weer weg, en je tekst staat er nog om aan te passen. */
  const undo = async () => {
    if (!saved || busy) return;
    setBusy(true);
    const r = await undoCaptureAction(saved.id, saved.soort).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setMessage(r?.error ?? t("vastgelegd.nietTerug"));
    setSaved(null);
    setMessage(t("vastgelegd.teruggehaald"));
  };
  return <main className="hb-capture" onPaste={e => {
    const f = pastedFiles(e.clipboardData)[0];
    if (f && !busy && !saved) { e.preventDefault(); choose(f); }
  }} onKeyDown={e => {
    if (e.defaultPrevented) return;
    if (e.key === "Escape") cancel();
    // Enter bewaart, Shift+Enter is een nieuwe regel (NT-2). Ctrl/Cmd+Enter bewaart overal, ook buiten het tekstvak.
    const inText = e.target instanceof HTMLTextAreaElement;
    if (e.key === "Enter" && !e.nativeEvent.isComposing && !saved && ((inText && !e.shiftKey && !e.altKey) || e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
  }}>
    <h1>{t("snel.titel")}</h1>
    {saved ? <>
      <p role="status">{message}</p>
      <div className="hb-capture-line">
        <Link href={saved.url} className="btn primary">{t("snel.open")}</Link>
        <button className="btn" disabled={busy} onClick={() => void undo()}>{t("ongedaan")}</button>
        <button className="btn ghost" onClick={cancel}>{t("snel.sluit")}</button>
      </div>
    </> : <fieldset disabled={busy} className="pop-form">
      <div className="hb-capture-line">
        {(["note", "todo", "item"] as const).map(k => <button key={k} type="button" className={target === k && !plek ? "btn primary small" : "btn small"} aria-pressed={target === k && !plek}
          onClick={() => { setTarget(k); setMessage(""); }}>{t(`snel.${k}`)}</button>)}
      </div>
      <textarea ref={veld} className="pop-input" rows={5} autoFocus maxLength={5000} value={text} onChange={e => type(e.target.value)}
        {...(regelAan ? er.volg : {})}
        onKeyDown={e => {
          if (regelAan && er.onToets(e)) return;
          // Alleen in de eerste regel staan herkenningen.
          if ((chips || plek) && e.currentTarget.selectionEnd <= eerste.length) invoer.backspace(e, eerste);
        }}
        placeholder={t("snel.plak")} aria-label={t("snel.plak")} aria-describedby="hb-capture-uitleg" />
      {/* De chips liggen over de uitleg heen: niets verspringt. */}
      <div className="hb-capture-hint">
        <p id="hb-capture-uitleg" className={"muted" + (chips && !(regelAan && er.wat) ? " is-weg" : "")} hidden={regelAan && Boolean(er.wat)}>{t(regelAan ? "eenRegel.vastleggenUitleg" : "invoer.vastleggenUitleg")}</p>
        {regelAan && <>
          <EenRegelLijst er={er} />
          <EenRegelBalk er={er} invoer={invoer} vandaag={dag} naKlik={() => veld.current?.focus()} zwevend={false} zin={plek || chips || target === "todo" ? undefined : t("eenRegel.notitie")} />
        </>}
        {chips && !(regelAan && er.wat) && <span className="hb-capture-chips">
          <Chips invoer={invoer} vandaag={dag} naKlik={() => veld.current?.focus()} />
          <span className="invoer-wordt">{wordtTekst(invoer.regel, dag)}</span>
        </span>}
        {!regelAan && <ChipsGelezen invoer={invoer} vandaag={dag} />}
      </div>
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
