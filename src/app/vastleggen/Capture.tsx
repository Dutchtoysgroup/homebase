"use client";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { ImagePlus, X } from "lucide-react";
import { ItemPicker } from "@/components/ItemPicker";
import { t } from "@/lib/teksten";
import { desktop } from "@/lib/desktop-client";
import { pastedFiles } from "@/lib/comment-format";
import { Chips, ChipsGelezen, useInvoer } from "@/components/Invoerregel";
import { captureOpties } from "@/lib/capture-model";
import { bewaarConcept, leesConcept, meldConcept, wisConcept } from "@/lib/concept";
import { vandaag } from "@/lib/datum";
import { wordtTekst } from "@/lib/invoer-tekst";
import { plakRegels } from "@/lib/invoer-model";
import { BordPlek, EenRegelBalk, EenRegelLijst, useEenRegel, useRegelBron } from "@/components/EenRegel";
import { maakGeplakt, MAX_PLAK } from "@/components/plak-regels";
import { PerApparaat } from "@/components/PerApparaat";
import { showToast, Toaster } from "@/components/Toast";
import { offerUndo, UndoLayer } from "@/components/UndoLayer";
import { isEenRegel, zonderPlek, type RegelBord } from "@/lib/een-regel-model";
import { captureAction, undoCaptureAction } from "./actions";

/** Het losse vastlegvenster van de desktop-app (`?venster=1`); dat sluit zichzelf na Annuleren of Bewaren. */
const inVenster = () => desktop() && new URLSearchParams(location.search).get("venster") === "1";
/** Zo lang staat "bewaard" met Openen en Ongedaan maken er nog, voor het losse venster sluit. */
const VENSTER_DICHT = 4000;

type Doel = "note" | "todo" | "item";

/**
 * Snel vastleggen. Na bewaren blijft het veld open en leeg voor de volgende (docs/ux-visie.md 4.3); de melding brengt je
 * naar wat je maakte of haalt het weer weg. Sluit je met tekst erin, dan blijft die als concept staan (NT-11).
 *
 * `item`: het item dat open stond (BO-10), dan staat "Bij een item" al klaar. `bord`: het bord waar je op stond; dat is
 * dan de plek, als grijze chip. `terug`: waar Annuleren heen gaat. `tekst`: wat een andere app hierheen deelde.
 */
export function Capture({ item: start, bord: startBord = null, terug, tekst: startTekst = "", eenRegel = false }: {
  item?: { id: string; title: string };
  bord?: RegelBord | null;
  terug?: string;
  tekst?: string;
  /** Labs-flag een-regel: # voor een bord en @ voor een collega. */
  eenRegel?: boolean;
} = {}) {
  const [target, setTarget] = useState<Doel>(start ? "item" : "note");
  const [item, setItem] = useState<{ id: string; title: string } | undefined>(start);
  const [plekBord, setPlekBord] = useState(eenRegel ? startBord : null);
  const [text, setText] = useState(startTekst);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [message, setMessage] = useState("");
  const [concept, setConcept] = useState(false);
  const [plak, setPlak] = useState<{ regels: string[]; voor: string } | null>(null);
  const [bewaard, setBewaard] = useState(false);
  const [bezig, setBezig] = useState(0);
  // Een afbeelding kan niet als concept bewaard worden: dan vragen we het één keer, in het venster zelf.
  const [zeker, setZeker] = useState(false);
  // De eerste regel leest mee (F5): een dag maakt er een to-do van, ook als je Notitie koos. Een update blijft tekst.
  const dag = vandaag();
  const veld = useRef<HTMLTextAreaElement>(null);
  const stand = useRegelBron(eenRegel);
  const { laad } = stand;
  useEffect(laad, [laad]);
  const opPlek = target === "item" ? null : plekBord;
  const invoer = useInvoer({ vandaag: dag }, stand.opties(captureOpties(target === "todo" ? "todo" : "note"), opPlek));
  const eerste = text.split("\n")[0]!;
  const { typ, zet } = invoer;
  const type = (value: string) => { setText(value); typ(value.split("\n")[0]!); };
  // Een concept van de vorige keer, of wat een andere app deelde.
  useEffect(() => {
    if (startTekst) return typ(startTekst.split("\n")[0]!);
    const c = leesConcept();
    if (!c || start) return;
    setTarget(c.doel);
    setText(c.tekst);
    typ(c.tekst.split("\n")[0]!);
    setConcept(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen bij het openen
  }, []);
  // Een keuze uit de lijst bij # of @ komt in de eerste regel; de cursor staat daarna erachter.
  const naar = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (naar.current === null) return;
    veld.current?.focus();
    veld.current?.setSelectionRange(naar.current, naar.current);
    naar.current = null;
  }, [text]);
  const er = useEenRegel({
    stand, invoer, vandaag: dag, plek: opPlek, el: () => veld.current,
    zetTekst: (regel, cursor) => {
      naar.current = cursor;
      type(regel + text.slice(eerste.length));
    },
  });
  const regelAan = eenRegel && target !== "item";
  const plek = regelAan && (isEenRegel(er.regel) || Boolean(opPlek));
  const bord = plek ? er.bord : null;
  // Een notitie zonder dag blijft zoals je hem typt, dus dan ook geen chips.
  const chips = target !== "item" && invoer.regel.stukken.length > 0 && (target === "todo" || invoer.regel.dag !== null);
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // Het losse venster sluit vanzelf na bewaren, tenzij je verder typt of klikt.
  useEffect(() => {
    if (!bewaard || bezig || text || file || !inVenster()) return;
    const timer = setTimeout(() => window.close(), VENSTER_DICHT);
    return () => clearTimeout(timer);
  }, [bewaard, bezig, text, file]);
  const choose = (f?: File) => {
    if (!f) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(f.type) || f.size > 10 * 1024 * 1024) return setMessage(t("snel.beeldFout"));
    setMessage(""); setFile(f);
  };
  const cancel = () => {
    if (file && !zeker) { setZeker(true); return setMessage(t("snel.beeldWeg")); }
    // Je tekst blijft als concept staan: de volgende keer staat hij er weer, en je kunt hem meteen weggooien (NT-11).
    if (text.trim() && target !== "item") {
      bewaarConcept({ tekst: text, doel: target });
      if (!inVenster()) meldConcept();
    } else if (!text.trim()) wisConcept();
    if (inVenster()) window.close();
    else location.assign(terug ?? "/mijn-werk");
  };
  const leeg = () => {
    setText("");
    setFile(undefined);
    zet({ tekst: "", weg: [], plekWeg: false });
    setConcept(false);
    setZeker(false);
    setMessage("");
    veld.current?.focus();
  };
  /** Meteen leeg voor de volgende. Lukt het niet, dan staat je tekst er weer, of de melding heeft Opnieuw. */
  const save = async () => {
    if ((!text.trim() && !file) || (target === "item" && !item) || (plek && !er.mag())) return;
    const form = new FormData();
    form.set("text", plek ? zonderPlek(eerste, er.regel.stukken) + text.slice(eerste.length) : text);
    if (bord) {
      form.set("boardId", bord.id);
      if (bord.groepId) form.set("groupId", bord.groepId);
      for (const id of er.regel.personen) form.append("assignees", id);
    }
    form.set("target", target);
    if (target === "item" && item) form.set("itemId", item.id);
    if (file) form.set("file", file);
    if (invoer.weg.length) form.set("letterlijk", JSON.stringify(invoer.weg.map((w) => w.tekst)));
    const voor = { text, file };
    leeg();
    await stuur(form, voor);
  };
  const stuur = async (form: FormData, voor: { text: string; file?: File }) => {
    setBezig((n) => n + 1);
    const result = await captureAction(form).catch(() => ({ ok: false as const, error: t("snel.fout") }));
    setBezig((n) => n - 1);
    if (!result.ok) {
      if (veld.current && !veld.current.value.trim()) {
        type(voor.text);
        setFile(voor.file);
        return setMessage(result.error);
      }
      return showToast(result.error, { error: true, actions: [{ label: t("invoer.opnieuw"), run: () => void stuur(form, voor) }] });
    }
    wisConcept();
    setBewaard(true);
    const openen = { label: t("invoer.openen"), run: () => { if (inVenster()) window.open(result.url, "_blank"); else location.assign(result.url); } };
    if (result.warning) return showToast(result.warning, { error: true, actions: [openen] });
    offerUndo(result.saved, {
      label: t("vastgelegd.teruggehaald"),
      run: async () => {
        const r = await undoCaptureAction(result.id, result.soort);
        if (!r.ok) throw new Error(r.error);
        // Je tekst staat er weer om aan te passen, als je intussen niets nieuws typte.
        if (veld.current && !veld.current.value.trim()) { type(voor.text); setFile(voor.file); }
        return { restored: 1, skipped: 0 };
      },
    }, { actions: [openen] });
  };
  const kiesDoel = (k: Doel) => { setTarget(k); setPlekBord(null); setMessage(""); veld.current?.focus(); };
  return <main className="hb-capture" onPaste={e => {
    const f = pastedFiles(e.clipboardData)[0];
    if (f) { e.preventDefault(); choose(f); }
  }} onKeyDown={e => {
    if (e.defaultPrevented) return;
    if (e.key === "Escape") { if (plak) setPlak(null); else cancel(); }
    // Enter bewaart, Shift+Enter is een nieuwe regel (NT-2). Ctrl/Cmd+Enter bewaart overal, ook buiten het tekstvak.
    const inText = e.target instanceof HTMLTextAreaElement;
    if (e.key === "Enter" && !e.nativeEvent.isComposing && ((inText && !e.shiftKey && !e.altKey) || e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
  }}>
    <h1>{t("snel.titel")}</h1>
    <div className="pop-form">
      <div className="hb-capture-line">
        {(["note", "todo", "item"] as const).map(k => <button key={k} type="button" className={target === k && !plek ? "btn primary small" : "btn small"} aria-pressed={target === k && !plek}
          onClick={() => kiesDoel(k)}>{t(`snel.${k}`)}</button>)}
        {opPlek && !er.regel.stukken.some((s) => s.soort === "bord") && <BordPlek bord={er.bord ?? opPlek} weg={() => { setPlekBord(null); veld.current?.focus(); }} />}
        {target === "item" && item && (
          <span className="chip c-gray er-plek">
            <span className="er-plek-naam">{t("snel.bij", { titel: item.title })}</span>
            <button type="button" aria-label={t("snel.wijzig")} title={t("snel.wijzig")} onClick={() => setItem(undefined)}><X aria-hidden /></button>
          </span>
        )}
      </div>
      {concept && text && <p className="hb-capture-concept muted" role="status">{t("concept.terug")} <button type="button" className="link-btn" onClick={() => { wisConcept(); leeg(); }}>{t("concept.weg")}</button></p>}
      <textarea ref={veld} className="pop-input" rows={5} autoFocus maxLength={5000} value={text} onChange={e => { setPlak(null); type(e.target.value); }}
        {...(regelAan ? er.volg : {})}
        onPaste={e => {
          // Een lijst voor to-do's of een bord: de tekst komt er gewoon in te staan, met de vraag of het losse regels zijn.
          const p = target === "todo" || bord ? plakRegels(e.clipboardData.getData("text/plain")) : null;
          if (p) setTimeout(() => setPlak({ regels: p.regels.slice(0, MAX_PLAK), voor: text }));
        }}
        onKeyDown={e => {
          if (regelAan && er.onToets(e)) return;
          // Alleen in de eerste regel staan herkenningen.
          if ((chips || plek) && e.currentTarget.selectionEnd <= eerste.length) invoer.backspace(e, eerste);
        }}
        placeholder={t("snel.plak")} aria-label={t("snel.plak")} aria-describedby="hb-capture-uitleg" />
      {plak && <div className="hb-capture-line" role="status">
        <span>{bord ? t("palet.plakItems", { n: plak.regels.length, bord: bord.title }) : t("palet.plakTodos", { n: plak.regels.length })}?</span>
        <button type="button" className="btn primary small" onClick={() => {
          const { regels, voor } = plak;
          setPlak(null);
          type(voor);
          void maakGeplakt(regels, dag, bord).then((n) => n && setBewaard(true));
          veld.current?.focus();
        }}>{t("snel.plakMaak", { n: plak.regels.length })}</button>
        <button type="button" className="btn small" onClick={() => { setPlak(null); veld.current?.focus(); }}>{t("snel.plakTekst")}</button>
      </div>}
      {/* De chips liggen over de uitleg heen: niets verspringt. */}
      <div className="hb-capture-hint">
        <p id="hb-capture-uitleg" className={"muted" + (chips && !(regelAan && er.wat) ? " is-weg" : "")} hidden={regelAan && Boolean(er.wat)}>{regelAan ? t("eenRegel.vastleggenUitleg") : <PerApparaat muis={t("invoer.vastleggenUitleg")} touch={t("invoer.vastleggenUitlegTouch")} />}</p>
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
          <button type="button" className="btn ghost small" onClick={() => { setFile(undefined); setZeker(false); setMessage(""); }}>{t("snel.verwijder")}</button>
        </> : <label className="btn ghost small hb-capture-bestand"><ImagePlus aria-hidden /> {t("snel.kiesBeeld")}
          <input type="file" className="sr-only" aria-label={t("snel.screenshot")} accept="image/png,image/jpeg,image/webp" onChange={e => choose(e.target.files?.[0])} /></label>}
      </div>
      {target === "item" && <>
        <strong>{t("snel.zichtbaar")}</strong>
        {!item && <ItemPicker onPick={setItem} />}
      </>}
      {message && <p role="alert">{message}</p>}
      <div className="hb-capture-line">
        <button type="button" className="btn primary" disabled={(!text.trim() && !file) || (target === "item" && !item)}
          onClick={() => void save()}>{t(target === "item" ? "snel.plaats" : "snel.bewaar")}</button>
        <button type="button" className="btn ghost" onClick={cancel}>{t(bewaard && !text ? "snel.sluit" : "updates.annuleren")}</button>
      </div>
    </div>
    <Toaster />
    <UndoLayer />
  </main>;
}
