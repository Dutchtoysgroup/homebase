"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCheck, FlaskConical, Keyboard, Search } from "lucide-react";
import { openRegel } from "@/components/inbox/open-regel";
import { addCommentAction, setBoardArchivedAction, setNotificationSavedAction } from "@/app/actions";
import { haalInboxAction, handelAfAction, herstelAction, mijnDagAction, pakOpAction, terugNaarTeDoenAction, vandaagInMijnWerkAction, vernieuwRegelAction, zetOpLaterAction, zetPersonenTerugAction, type InboxResultaat } from "@/app/inbox-actions";
import type { InboxPagina, InboxTellers, MeldingStand } from "@/lib/inbox-nul";
import { kortMoment, laterKeuzes, REGELS_PER_KEER, stap as stapIn, verdwijntNaAfhandelen, voegToe, volgendeNa, type InboxRegel, type InboxWeergave } from "@/lib/inbox-nul-model";
import { announceNotificationsRead } from "@/lib/notification-events";
import { showToast } from "@/components/Toast";
import { offerUndo } from "@/components/UndoLayer";
import { announceRowsChanged } from "@/components/database/useDatabase";
import { Bone } from "@/components/Skeletons";
import { t, type TekstKey } from "@/lib/teksten";
import { useLab } from "@/components/Labs";
import { useVegen } from "@/components/useVegen";
import { InboxRij, isTerugzetten, regelTitel, type RijActies } from "./InboxRij";
import { LaterKiezer } from "./LaterKiezer";
import { useCommando } from "@/components/Toetsen";
import { ToetsenHulp } from "./ToetsenHulp";
import { actieVoor, metToets } from "./toetsen";

/**
 * Inbox naar nul (Labs-flag `inbox-naar-nul`, docs/ux-visie.md 4.1). Eén regel per item; afhandelen, later,
 * antwoorden in de regel en openen in het zijpaneel, met de muis (knoppen en menu ⋯) en met één toets. Alles direct
 * (optimistisch) en terug te draaien met Ongedaan maken of Ctrl+Z (de stapel van de hele app, src/lib/undo-stack.ts);
 * mislukt de server, dan komt de regel terug.
 *
 * Focus: er is altijd één actieve regel (roving tabindex in een grid). Na afhandelen gaat hij naar de volgende, of
 * de vorige als het de laatste was; is de lijst leeg, dan naar de kop van de nul-staat. Nooit naar de pagina zelf.
 */

const TABS: { id: InboxWeergave; label: TekstKey; teller?: keyof InboxTellers; url: string | null }[] = [
  { id: "todo", label: "inboxNul.tab.todo", teller: "todo", url: null },
  { id: "later", label: "inboxNul.tab.later", teller: "later", url: "later" },
  { id: "done", label: "inboxNul.tab.done", url: "afgehandeld" },
  { id: "mentions", label: "inbox.tabGenoemd", teller: "mentions", url: "mentions" },
  { id: "assigned", label: "inbox.tabToegewezen", teller: "assigned", url: "assigned" },
  { id: "saved", label: "inbox.tabBewaard", teller: "saved", url: "saved" },
];

const LEEG: Record<InboxWeergave, TekstKey> = {
  todo: "inboxNul.leeg.todo",
  later: "inboxNul.leeg.later",
  done: "inboxNul.leeg.done",
  mentions: "inbox.leegGenoemd",
  assigned: "inbox.leegToegewezen",
  saved: "inbox.leegBewaard",
};

/** Een stap die terug kan: meldingen terugzetten, of "Ik pak het op" terugdraaien. */
type Stap =
  | { soort: "standen"; standen: MeldingStand[]; regel: InboxRegel; index: number; weergave: InboxWeergave; verdween: boolean; ook?: () => Promise<void> }
  | { soort: "pakOp"; regel: InboxRegel; propId: string; voor: string[] };

const SESSIE = "hb-inbox-nul";
const VERDWIJN_MS = 170;

const minderBeweging = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Waar elke regel nu op het scherm staat (met een lopende verschuiving erbij), voor het schuiven hieronder. */
function posities(lijst: HTMLElement | null): Map<string, number> {
  const m = new Map<string, number>();
  lijst?.querySelectorAll<HTMLElement>(":scope > [data-key]").forEach((el) => m.set(el.dataset.key!, el.getBoundingClientRect().top));
  return m;
}

/**
 * Een weggehaalde of uitgeklapte regel laat de rest niet verspringen: de regels eronder staan direct op hun nieuwe
 * plek, maar beginnen visueel waar ze stonden en glijden met een transform naar hun plek (FLIP). Een transform telt
 * niet als verschuiving van de layout, en de beweging loopt soepel door als je snel achter elkaar afhandelt.
 */
function schuif(lijst: HTMLElement | null, voor: Map<string, number>) {
  if (!lijst) return;
  const els = [...lijst.querySelectorAll<HTMLElement>(":scope > [data-key]")];
  for (const el of els) {
    el.style.transition = "none";
    el.style.transform = "";
  }
  const verschil = els.map((el) => {
    const was = voor.get(el.dataset.key!);
    return was === undefined ? 0 : was - el.getBoundingClientRect().top;
  });
  els.forEach((el, i) => {
    if (Math.abs(verschil[i]) >= 0.5) el.style.transform = `translateY(${verschil[i]}px)`;
  });
  void lijst.offsetHeight;
  requestAnimationFrame(() => {
    els.forEach((el, i) => {
      if (Math.abs(verschil[i]) < 0.5) return;
      el.style.transition = "transform var(--response-fast) var(--ease-spring)";
      el.style.transform = "";
      el.addEventListener("transitionend", () => { el.style.transition = ""; }, { once: true });
    });
  });
}

function doelVan(r: InboxRegel) {
  return r.pageId ? { pageId: r.pageId } : { ids: r.ids };
}

const GEEN_TELLERS: InboxTellers = { todo: 0, later: 0, mentions: 0, assigned: 0, saved: 0, eersteTerug: null };

/** `initial` is null als de server de eerste lijst niet kon ophalen: dan staat er "Opnieuw proberen" in de lijst zelf. */
export function InboxNul({ initial, begin, labsRegel, vandaag: vandaagStart }: { initial: InboxPagina | null; begin: InboxWeergave; labsRegel: boolean; vandaag: number | null }) {
  const router = useRouter();
  const paneel = useSearchParams().get("item");
  const [weergave, setWeergave] = useState<InboxWeergave>(begin);
  const [regels, setRegels] = useState<InboxRegel[] | null>(initial?.regels ?? null);
  const [meer, setMeer] = useState(initial?.meer ?? false);
  const [tellers, setTellers] = useState<InboxTellers>(initial?.tellers ?? GEEN_TELLERS);
  const [fout, setFout] = useState<string | null>(initial ? null : t("inboxNul.fout"));
  const [actief, setActief] = useState<string | null>(initial?.regels[0]?.key ?? null);
  const [uitgeklapt, setUitgeklapt] = useState<string | null>(null);
  const [antwoord, setAntwoord] = useState<string | null>(null);
  const [weg, setWeg] = useState<ReadonlySet<string>>(() => new Set());
  const [later, setLater] = useState<{ regel: InboxRegel; anker: HTMLElement | null } | null>(null);
  const [hulp, setHulp] = useState(false);
  const [zoek, setZoek] = useState("");
  const [vandaag, setVandaag] = useState<number | null>(vandaagStart);
  const [ladenMeer, setLadenMeer] = useState(false);
  const [focusVraag, setFocusVraag] = useState(0);
  const rijen = useRef(new Map<string, HTMLDivElement>());
  const leegKop = useRef<HTMLHeadingElement>(null);
  const lijstRef = useRef<HTMLDivElement>(null);
  const teSchuiven = useRef<Map<string, number> | null>(null);
  const zoekVeld = useRef<HTMLInputElement>(null);
  const concepten = useRef(new Map<string, string>());
  const laadSeq = useRef(0);
  const regelsRef = useRef(regels);
  const cache = useRef(new Map<InboxWeergave, { regels: InboxRegel[]; meer: boolean }>());

  const zichtbaar = useMemo(() => (regels ?? []).filter((r) => !weg.has(r.key)), [regels, weg]);
  const keys = useMemo(() => zichtbaar.map((r) => r.key), [zichtbaar]);

  /** Maak deze regel actief en zet de focus erop (of op de nul-staat als er niets meer is). */
  const ga = useCallback((key: string | null) => {
    setActief(key);
    setFocusVraag((n) => n + 1);
  }, []);

  useLayoutEffect(() => {
    if (!focusVraag) return;
    const el = actief ? rijen.current.get(actief) : null;
    if (el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest" });
    } else if (leegKop.current) leegKop.current.focus();
    else lijstRef.current?.focus();
  }, [focusVraag, actief]);

  // Na het weghalen van een regel: de rest glijdt omhoog in plaats van te verspringen.
  useLayoutEffect(() => {
    const voor = teSchuiven.current;
    teSchuiven.current = null;
    if (voor) schuif(lijstRef.current, voor);
  }, [regels, uitgeklapt, antwoord]);

  // De eerste regel heeft de focus bij binnenkomst; terug van een pagina dezelfde regel (IB-9).
  useEffect(() => {
    if (!initial) return;
    let key = initial.regels[0]?.key ?? null;
    try {
      const s = JSON.parse(sessionStorage.getItem(SESSIE) ?? "null") as { weergave?: string; actief?: string } | null;
      if (s?.weergave === initial.weergave && s.actief && initial.regels.some((r) => r.key === s.actief)) key = s.actief;
    } catch {
      /* geen opslag */
    }
    ga(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSIE, JSON.stringify({ weergave, actief }));
    } catch {
      /* geen opslag */
    }
  }, [weergave, actief]);

  // Eenmalig: de regel "Je doet mee aan Labs" (besluit 37). De server besliste al; hier alleen onthouden.
  useEffect(() => {
    if (labsRegel) document.cookie = "hb-labs-inbox-gezien=1; path=/; max-age=31536000; samesite=lax";
  }, [labsRegel]);

  const rijRef = useCallback((key: string, el: HTMLDivElement | null) => {
    if (el) rijen.current.set(key, el);
    else rijen.current.delete(key);
  }, []);

  // --- Laden ----------------------------------------------------------------------------------

  const laad = useCallback(async (w: InboxWeergave, opts: { vanaf?: number; zoek?: string; stil?: boolean; aantal?: number } = {}) => {
    const mijn = ++laadSeq.current;
    if (!opts.vanaf && !opts.stil) setFout(null);
    let r: InboxResultaat<InboxPagina>;
    try {
      r = await haalInboxAction(w, opts.vanaf ?? 0, opts.zoek ?? "", opts.aantal);
    } catch {
      r = { ok: false, error: t("inboxNul.fout") };
    }
    if (mijn !== laadSeq.current) return null;
    if (!r.ok) {
      if (!opts.vanaf) {
        if (!opts.stil) setFout(r.error);
      } else showToast(r.error, { error: true });
      return null;
    }
    setTellers(r.tellers);
    return r;
  }, []);

  const kiesTab = async (w: InboxWeergave) => {
    if (w === weergave) return;
    if (regels) cache.current.set(weergave, { regels, meer });
    setWeergave(w);
    setUitgeklapt(null);
    setAntwoord(null);
    setZoek("");
    const url = new URL(window.location.href);
    const tab = TABS.find((x) => x.id === w)!.url;
    if (tab) url.searchParams.set("tab", tab);
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
    const eerder = cache.current.get(w);
    setRegels(eerder?.regels ?? null);
    setMeer(eerder?.meer ?? false);
    const r = await laad(w);
    if (!r) return;
    setRegels(r.regels);
    setMeer(r.meer);
    setActief(r.regels[0]?.key ?? null);
  };

  const meerLaden = async () => {
    if (!regels || ladenMeer) return null;
    setLadenMeer(true);
    const r = await laad(weergave, { vanaf: zichtbaar.length, zoek });
    setLadenMeer(false);
    if (!r) return null;
    const nieuw = voegToe(regels, r.regels);
    setRegels(nieuw);
    setMeer(r.meer);
    return nieuw;
  };

  // Zoeken in Afgehandeld (en de andere weergaven): even wachten met typen.
  useEffect(() => {
    if (weergave !== "done" && !zoek) return;
    const tijd = setTimeout(async () => {
      const r = await laad(weergave, { zoek });
      if (!r) return;
      setRegels(r.regels);
      setMeer(r.meer);
      setActief(r.regels[0]?.key ?? null);
    }, 220);
    return () => clearTimeout(tijd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoek]);

  // Terug naar het tabblad na een tijdje weg: stil verversen (nieuwe meldingen, wat van later terugkwam).
  useEffect(() => {
    let weg = 0;
    const zicht = async () => {
      if (document.visibilityState === "hidden") {
        weg = Date.now();
        return;
      }
      if (!weg || Date.now() - weg < 30_000 || later || antwoord) return;
      // Evenveel regels als er al stonden, zodat "Meer laden" niet terugklapt (IB-13).
      const geladen = regelsRef.current?.length ?? 0;
      const r = await laad(weergave, { zoek, stil: true, aantal: Math.min(1000, Math.max(REGELS_PER_KEER, geladen)) });
      if (!r) return;
      setRegels(r.regels);
      setMeer(r.meer);
      setActief((a) => (a && r.regels.some((x) => x.key === a) ? a : r.regels[0]?.key ?? null));
    };
    document.addEventListener("visibilitychange", zicht);
    return () => document.removeEventListener("visibilitychange", zicht);
  }, [laad, weergave, zoek, later, antwoord]);

  // De nul-staat wijst vooruit: hoeveel er vandaag in Mijn werk staat.
  useEffect(() => {
    if (weergave !== "todo" || zichtbaar.length || vandaag !== null || !regels) return;
    void vandaagInMijnWerkAction().then((r) => r.ok && setVandaag(r.n));
  }, [weergave, zichtbaar.length, vandaag, regels]);

  // Het zijpaneel ging dicht (Esc): dezelfde regel weer actief, en die regel vers (je las er misschien al iets).
  const vorigPaneel = useRef<string | null>(paneel);
  useEffect(() => {
    const was = vorigPaneel.current;
    vorigPaneel.current = paneel;
    if (!was || paneel) return;
    const regel = regels?.find((r) => r.pageId === was);
    if (!regel) return;
    ga(regel.key);
    void vernieuwRegelAction(weergave, regel.key).then((r) => {
      if (!r.ok) return;
      setTellers(r.tellers);
      setRegels((lijst) => lijst?.map((x) => (x.key === regel.key ? r.regel ?? { ...x, ongelezen: 0 } : x)) ?? null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paneel]);

  // --- Optimistisch wijzigen ------------------------------------------------------------------

  const zetRegel = (key: string, fn: (r: InboxRegel) => InboxRegel) => setRegels((lijst) => lijst?.map((x) => (x.key === key ? fn(x) : x)) ?? null);

  /** Leg vast waar de regels nu staan, vlak voor een wijziging die ze verplaatst; de layout-effect laat ze glijden. */
  const voorSchuiven = () => {
    if (!minderBeweging() && !teSchuiven.current) teSchuiven.current = posities(lijstRef.current);
  };

  /** Laat een regel wegglijden; de focus gaat meteen naar de volgende (of vorige). */
  const laatGaan = (regel: InboxRegel) => {
    const volgende = volgendeNa(keys, regel.key);
    setWeg((s) => new Set(s).add(regel.key));
    ga(volgende);
    window.setTimeout(() => {
      // Een open antwoordveld vervaagt mee en gaat pas samen met de regel weg, zodat de rest maar één keer schuift.
      voorSchuiven();
      setUitgeklapt((u) => (u === regel.key ? null : u));
      setAntwoord((a) => (a === regel.key ? null : a));
      setRegels((lijst) => lijst?.filter((x) => x.key !== regel.key) ?? null);
      setWeg((s) => {
        const n = new Set(s);
        n.delete(regel.key);
        return n;
      });
    }, minderBeweging() ? 0 : VERDWIJN_MS);
  };

  /** Zet een regel terug op zijn plek (na een mislukte opslag, of bij Ongedaan maken). */
  const zetTerug = (regel: InboxRegel, index: number) => {
    voorSchuiven();
    setWeg((s) => {
      if (!s.has(regel.key)) return s;
      const n = new Set(s);
      n.delete(regel.key);
      return n;
    });
    setRegels((lijst) => {
      const l = (lijst ?? []).filter((x) => x.key !== regel.key);
      l.splice(Math.min(index, l.length), 0, regel);
      return l;
    });
    ga(regel.key);
  };

  /** Een stap terugdraaien. Lukt het niet, dan een fout: de laag zet de stap terug en biedt "Opnieuw". */
  const ongedaan = async (s: Stap) => {
    if (s.soort === "pakOp") {
      const r = await zetPersonenTerugAction(s.regel.pageId!, s.propId, s.voor);
      if (!r.ok) throw new Error(r.error);
      announceRowsChanged();
      return;
    }
    if (s.weergave === weergave) {
      if (s.verdween) zetTerug(s.regel, s.index);
      else {
        zetRegel(s.regel.key, () => s.regel);
        ga(s.regel.key);
      }
    }
    await s.ook?.();
    const r = await herstelAction(s.standen);
    if (!r.ok) throw new Error(r.error);
    setTellers(r.tellers);
    announceNotificationsRead(1);
  };
  /**
   * Een stap op de stapel van de hele app, met de melding en de knop Ongedaan maken. Ook na weggaan van de Inbox:
   * terugzetten gaat via de server; staat de Inbox open, dan komt de regel ook weer in beeld.
   */
  const bied = (tekst: string, s: Stap) =>
    offerUndo(tekst, {
      label: t("inboxNul.teruggezet"),
      scope: "inbox-nul",
      run: async () => {
        await ongedaanRef.current(s);
        return { restored: 1, skipped: 0 };
      },
    });

  /**
   * Eén wijziging aan een regel: meteen in beeld, de server volgt. Mislukt het, dan komt de regel terug met
   * "Niet opgeslagen · Opnieuw". Lukt het, dan staat de stap op de stapel voor Ongedaan maken.
   */
  const wijzig = async (
    regel: InboxRegel,
    opts: { verdwijnt: boolean; patch?: (r: InboxRegel) => InboxRegel; server: () => Promise<InboxResultaat<{ standen: MeldingStand[]; tellers: InboxTellers }>>; tekst: string; ook?: () => Promise<void> },
  ) => {
    const index = (regels ?? []).findIndex((x) => x.key === regel.key);
    if (opts.verdwijnt) laatGaan(regel);
    else {
      if (opts.patch) zetRegel(regel.key, opts.patch);
      ga(stapIn(keys, regel.key, 1));
    }
    let r: Awaited<ReturnType<typeof opts.server>>;
    try {
      r = await opts.server();
    } catch {
      r = { ok: false, error: t("inboxNul.nietOpgeslagen") };
    }
    if (!r.ok) {
      if (opts.verdwijnt) zetTerug(regel, index);
      else zetRegel(regel.key, () => regel);
      showToast(r.error === t("inboxNul.fout") ? t("inboxNul.nietOpgeslagen") : `${t("inboxNul.nietOpgeslagen")}: ${r.error}`, { error: true, action: { label: t("inboxNul.opnieuw"), run: () => void wijzig(regel, opts) } });
      return false;
    }
    setTellers(r.tellers);
    announceNotificationsRead(r.standen.length || 1);
    bied(opts.tekst, { soort: "standen", standen: r.standen, regel, index, weergave, verdween: opts.verdwijnt, ook: opts.ook });
    return true;
  };

  const afhandelen = (regel: InboxRegel) => {
    if (isTerugzetten(regel, weergave)) return terugNaarTeDoen(regel);
    void wijzig(regel, {
      verdwijnt: verdwijntNaAfhandelen(weergave),
      patch: (x) => ({ ...x, ongelezen: 0, later: null, terug: null, meldingen: x.meldingen.map((n) => ({ ...n, read: true })) }),
      server: () => handelAfAction(doelVan(regel)),
      tekst: t("inboxNul.afgehandeld"),
    });
  };

  const terugNaarTeDoen = (regel: InboxRegel) => {
    void wijzig(regel, {
      verdwijnt: weergave === "done",
      patch: (x) => ({ ...x, ongelezen: Math.max(1, x.ongelezen) }),
      // Alleen de nieuwste melding: genoeg om het item terug in Te doen te zetten, zonder oude stapels.
      server: () => terugNaarTeDoenAction({ ids: regel.ids.slice(0, 1) }),
      tekst: t("inboxNul.terugInTeDoen"),
    });
  };

  const kiesLater = (regel: InboxRegel, tot: string, ofEerder: boolean) => {
    setLater(null);
    void wijzig(regel, {
      verdwijnt: weergave === "todo" || weergave === "done",
      patch: (x) => ({ ...x, later: { tot, ofEerder }, ongelezen: 0, terug: null }),
      server: () => zetOpLaterAction(doelVan(regel), { tot, ofEerder }),
      tekst: t("inboxNul.opLater", { wanneer: kortMoment(tot) }),
    });
  };

  /** Morgen of Volgende week uit de snelle rij: hetzelfde moment als in de kiezer, ook met "of eerder". */
  const snelLater = (regel: InboxRegel, wanneer: "morgen" | "volgendeWeek") => {
    const keuzes = laterKeuzes();
    // Valt volgende week samen met maandag, dan heet die keuze daar Maandag.
    const k = keuzes.find((x) => x.key === wanneer) ?? keuzes.find((x) => x.key === "maandag") ?? keuzes[0];
    kiesLater(regel, k.tot, true);
  };

  /** Een stil bord archiveren (IB-17): het bord én de melding, in één stap terug te draaien. */
  const archiveer = (regel: InboxRegel) => {
    const bord = regel.pageId;
    if (!bord) return;
    void wijzig(regel, {
      verdwijnt: verdwijntNaAfhandelen(weergave),
      patch: (x) => ({ ...x, ongelezen: 0, meldingen: x.meldingen.map((n) => ({ ...n, read: true })) }),
      server: async () => {
        const a = await setBoardArchivedAction(bord, true);
        return a.ok ? handelAfAction(doelVan(regel)) : a;
      },
      tekst: t("melding.bordGearchiveerd", { titel: regelTitel(regel) }),
      ook: async () => {
        const a = await setBoardArchivedAction(bord, false);
        if (!a.ok) throw new Error(a.error);
      },
    });
  };

  /** M: op Mijn dag, of eraf. De regel blijft staan; de melding verandert niet. */
  const mijnDag = async (regel: InboxRegel) => {
    const id = regel.pageId;
    if (!id) return;
    const r = await mijnDagAction(id).catch(() => ({ ok: false as const, error: t("inboxNul.nietOpgeslagen") }));
    if (!r.ok) {
      const kan = r.error === t("inboxNul.mijnDag.nietVanJou") && regel.persoonKolom;
      return showToast(r.error, { error: true, ...(kan ? { action: { label: t("inboxNul.pakOp.knop"), run: () => void pakOp(regel) } } : {}) });
    }
    const tekst = (op: boolean) => t(op ? "inboxNul.mijnDag.erop" : "inboxNul.mijnDag.eraf", { titel: regelTitel(regel) });
    offerUndo(tekst(r.op), {
      label: tekst(!r.op),
      scope: "inbox-nul",
      run: async () => {
        const terug = await mijnDagAction(id, !r.op);
        if (!terug.ok) throw new Error(terug.error);
        return { restored: 1, skipped: 0 };
      },
    });
  };

  const nuTerug = (regel: InboxRegel) => {
    void wijzig(regel, {
      verdwijnt: weergave === "later",
      patch: (x) => ({ ...x, later: null, ongelezen: x.ids.length }),
      server: async () => {
        const r = await herstelAction(regel.ids.map((id) => ({ id, gelezen: false, later: null, terug: null })));
        return r.ok ? { ok: true as const, tellers: r.tellers, standen: regel.ids.map((id) => ({ id, gelezen: true, later: regel.later, terug: null })) } : r;
      },
      tekst: t("inboxNul.nuTerugGezet"),
    });
  };

  const allesAfhandelen = async () => {
    if (!regels?.length) return;
    const voor = regels;
    const voorMeer = meer;
    setWeg(new Set(voor.map((r) => r.key)));
    ga(null);
    const r = await handelAfAction({ alles: true }).catch(() => ({ ok: false as const, error: t("inboxNul.nietOpgeslagen") }));
    if (!r.ok) {
      setWeg(new Set());
      ga(voor[0]?.key ?? null);
      return showToast(t("inboxNul.nietOpgeslagen"), { error: true, action: { label: t("inboxNul.opnieuw"), run: () => void allesAfhandelen() } });
    }
    window.setTimeout(() => {
      setRegels([]);
      setMeer(false);
      setWeg(new Set());
    }, minderBeweging() ? 0 : VERDWIJN_MS);
    setTellers(r.tellers);
    announceNotificationsRead(r.standen.length || 1);
    const zichtbaarVoor = weergave;
    // Het aantal komt van de server: ook wat nog niet geladen was. Wat op later staat, blijft daar.
    offerUndo(r.regels === 1 ? t("inboxNul.allesAfgehandeld1") : t("inboxNul.allesAfgehandeld", { n: r.regels }), {
      label: t("inboxNul.teruggezet"),
      scope: "inbox-nul",
      run: async () => {
        if (weergaveRef.current === zichtbaarVoor) {
          setRegels(voor);
          setMeer(voorMeer);
          ga(voor[0]?.key ?? null);
        }
        // In stukken: de server neemt er hooguit duizend per keer aan.
        for (let i = 0; i < r.standen.length; i += 1000) {
          const h = await herstelAction(r.standen.slice(i, i + 1000));
          if (!h.ok) throw new Error(h.error);
          setTellers(h.tellers);
        }
        announceNotificationsRead(1);
        return { restored: r.regels, skipped: 0 };
      },
    });
  };

  const openen = (regel: InboxRegel) => {
    if (!regel.meldingen.length) return;
    setActief(regel.key);
    openRegel(regel, (href) => router.push(href));
  };

  const antwoorden = (regel: InboxRegel) => {
    if (!regel.pageId || (!regel.antwoordOp && !regel.magReageren)) return showToast(t("inboxNul.antwoordenKanNiet"));
    setActief(regel.key);
    voorSchuiven();
    setUitgeklapt(regel.key);
    setAntwoord(regel.key);
  };

  const annuleer = (regel: InboxRegel) => {
    voorSchuiven();
    setAntwoord(null);
    setUitgeklapt(null);
    ga(regel.key);
  };

  /** Ctrl+Enter: eerst afhandelen (zodat Ongedaan maken alles terugzet), dan versturen; mislukt dat, dan komt alles terug. */
  const verstuur = async (regel: InboxRegel, tekst: string) => {
    const index = (regels ?? []).findIndex((x) => x.key === regel.key);
    const verdwijnt = verdwijntNaAfhandelen(weergave);
    if (verdwijnt) laatGaan(regel);
    else {
      voorSchuiven();
      setAntwoord(null);
      setUitgeklapt(null);
      zetRegel(regel.key, (x) => ({ ...x, ongelezen: 0 }));
      ga(stapIn(keys, regel.key, 1));
    }
    const terug = (fout: string) => {
      if (verdwijnt) zetTerug(regel, index);
      else zetRegel(regel.key, () => regel);
      voorSchuiven();
      setUitgeklapt(regel.key);
      setAntwoord(regel.key);
      showToast(`${t("inboxNul.nietVerstuurd")}: ${fout}`, { error: true, action: { label: t("inboxNul.opnieuw"), run: () => void verstuur(regel, tekst) } });
    };
    const af = await handelAfAction(doelVan(regel)).catch(() => ({ ok: false as const, error: t("inboxNul.nietOpgeslagen") }));
    if (!af.ok) return terug(af.error);
    const c = await addCommentAction(regel.pageId!, { body: tekst, ...(regel.antwoordOp ? { parentId: regel.antwoordOp } : {}) }).catch(() => ({ ok: false as const, error: t("inboxNul.nietOpgeslagen") }));
    if (!c.ok) {
      await herstelAction(af.standen).catch(() => null);
      return terug(c.error);
    }
    concepten.current.delete(regel.key);
    setTellers(af.tellers);
    announceNotificationsRead(af.standen.length || 1);
    bied(t("inboxNul.verstuurd"), { soort: "standen", standen: af.standen, regel, index, weergave, verdween: verdwijnt });
  };

  const pakOp = async (regel: InboxRegel): Promise<boolean> => {
    if (!regel.pageId) return false;
    const r = await pakOpAction(regel.pageId).catch(() => ({ ok: false as const, error: t("inboxNul.nietOpgeslagen") }));
    if (!r.ok) {
      showToast(r.error, { error: true });
      return false;
    }
    if (r.al) showToast(t("inboxNul.pakOp.al", { kolom: r.kolom }));
    else {
      announceRowsChanged();
      bied(t("inboxNul.pakOp.gedaan", { kolom: r.kolom }), { soort: "pakOp", regel, propId: r.propId, voor: r.voor });
    }
    return true;
  };

  const bewaren = async (regel: InboxRegel) => {
    const bewaard = !regel.bewaard;
    zetRegel(regel.key, (x) => ({ ...x, bewaard, meldingen: x.meldingen.map((n, i) => (bewaard ? (i === 0 ? { ...n, saved: true } : n) : { ...n, saved: false })) }));
    const ids = bewaard ? regel.ids.slice(0, 1) : regel.meldingen.filter((n) => n.saved).map((n) => n.id);
    const r = await Promise.all(ids.map((id) => setNotificationSavedAction(id, bewaard))).catch(() => [{ ok: false as const, error: t("inboxNul.nietOpgeslagen") }]);
    const mis = r.find((x) => !x.ok);
    if (mis && !mis.ok) {
      zetRegel(regel.key, () => regel);
      return showToast(mis.error, { error: true });
    }
    const tel = (n: number) => setTellers((x) => ({ ...x, saved: Math.max(0, x.saved + n) }));
    tel(bewaard ? 1 : -1);
    offerUndo(bewaard ? t("inboxNul.bewaard") : t("inboxNul.nietMeerBewaard"), {
      label: bewaard ? t("inboxNul.nietMeerBewaard") : t("inboxNul.weerBewaard"),
      scope: "inbox-nul",
      run: async () => {
        const terug = await Promise.all(ids.map((id) => setNotificationSavedAction(id, !bewaard)));
        const niet = terug.find((x) => !x.ok);
        if (niet && !niet.ok) throw new Error(niet.error);
        zetRegel(regel.key, (x) => ({ ...x, bewaard: regel.bewaard, meldingen: x.meldingen.map((n) => (ids.includes(n.id) ? { ...n, saved: !bewaard } : n)) }));
        tel(bewaard ? -1 : 1);
        return { restored: 1, skipped: 0 };
      },
    });
  };

  const klap = (regel: InboxRegel, open?: boolean) => {
    const nu = open ?? uitgeklapt !== regel.key;
    voorSchuiven();
    setUitgeklapt(nu ? regel.key : null);
    if (!nu && antwoord === regel.key) setAntwoord(null);
    ga(regel.key);
  };

  const acties: RijActies = {
    afhandelen,
    later: (r, anker) => {
      setActief(r.key);
      setLater({ regel: r, anker });
    },
    antwoorden,
    openen,
    klap,
    pakOp,
    bewaren: (r) => void bewaren(r),
    mijnDag: (r) => void mijnDag(r),
    snelLater,
    archiveer,
    terugNaarTeDoen,
    nuTerug,
    actief: (r) => setActief(r.key),
    naarRij: (r) => ga(r.key),
    verstuur: (r, tekst) => void verstuur(r, tekst),
    annuleer,
    concept: (r, tekst) => {
      if (tekst !== undefined) concepten.current.set(r.key, tekst);
      return concepten.current.get(r.key) ?? "";
    },
  };

  // Vegen op een telefoon (Labs, mobiel-duim): rechts afhandelen, links later. Lang drukken opent het menu ⋯.
  useVegen(lijstRef, {
    aan: useLab("mobiel-duim"),
    rij: ".inul-rij",
    menu: ".inul-meer",
    actie: (rij, richting) => {
      const r = zichtbaar.find((x) => x.key === rij.dataset.key);
      if (!r) return null;
      if (richting === "links") return weergave === "done" ? null : { label: t("inboxNul.later"), run: () => acties.later(r, rij.querySelector<HTMLElement>(".inul-meer")) };
      return isTerugzetten(r, weergave)
        ? { label: t("inboxNul.terugNaarTeDoen"), run: () => terugNaarTeDoen(r) }
        : { label: t("inboxNul.afhandelen"), run: () => acties.afhandelen(r) };
    },
  });

  // --- Toetsen: één handler, buiten tekstvelden ---------------------------------------------------

  const laatste = useRef({ acties, keys, actief, regels: zichtbaar, meer, meerLaden, uitgeklapt, ga, weergave, later, hulp, paneel });
  laatste.current = { acties, keys, actief, regels: zichtbaar, meer, meerLaden, uitgeklapt, ga, weergave, later, hulp, paneel };

  useEffect(() => {
    const opToets = async (e: KeyboardEvent) => {
      const s = laatste.current;
      if (e.defaultPrevented || s.paneel || s.later || s.hulp) return;
      const doel = e.target as HTMLElement | null;
      if (doel?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], .item-panel")) return;
      const actie = actieVoor(e);
      // Ctrl+Z hoort bij de laag van de hele app (src/components/UndoLayer.tsx): je laatste stap, waar die ook was.
      if (!actie || actie === "ongedaan") return;
      // Een knop in de regel zelf: Enter en Spatie zijn voor die knop.
      if ((e.key === "Enter" || e.key === " ") && doel?.closest("button, a")) return;
      const regel = s.regels.find((r) => r.key === s.actief) ?? null;
      e.preventDefault();
      switch (actie) {
        case "volgende": {
          const i = s.actief ? s.keys.indexOf(s.actief) : -1;
          if (i === s.keys.length - 1 && s.meer) {
            const nieuw = await s.meerLaden();
            if (nieuw) s.ga(stapIn(nieuw.map((r) => r.key), s.actief, 1));
            return;
          }
          return s.ga(stapIn(s.keys, s.actief, 1));
        }
        case "vorige":
          return s.ga(stapIn(s.keys, s.actief, -1));
        case "eerste":
          return s.ga(s.keys[0] ?? null);
        case "laatste":
          return s.ga(s.keys.at(-1) ?? null);
        case "hulp":
          return setHulp(true);
        case "zoeken":
          if (s.weergave !== "done") await kiesTabRef.current("done");
          return zoekVeld.current?.focus();
      }
      if (!regel) return;
      switch (actie) {
        case "afhandelen":
          return s.acties.afhandelen(regel);
        case "later":
          return s.acties.later(regel, rijen.current.get(regel.key)?.querySelector<HTMLElement>(".inul-c-acties") ?? null);
        case "mijnDag":
          return e.repeat ? undefined : s.acties.mijnDag(regel);
        case "antwoorden":
          return s.acties.antwoorden(regel);
        case "openen":
          return s.acties.openen(regel);
        case "uitklappen":
          return s.acties.klap(regel, true);
        case "inklappen":
          return s.uitgeklapt === regel.key ? s.acties.klap(regel, false) : undefined;
      }
    };
    const luister = (e: KeyboardEvent) => void opToets(e);
    document.addEventListener("keydown", luister);
    return () => document.removeEventListener("keydown", luister);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Dezelfde acties in Ctrl+K onder "Op dit scherm". De toetsen zelf loopt de handler hierboven na.
  const gekozen = zichtbaar.find((r) => r.key === actief) ?? null;
  const inPalet = (actie: (r: InboxRegel) => void, mag: (r: InboxRegel) => boolean = () => true) =>
    [() => (gekozen ? actie(gekozen) : false), { kan: () => Boolean(gekozen && mag(gekozen)) }] as const;
  useCommando("lijst.afhandelen", ...inPalet((r) => acties.afhandelen(r), (r) => !isTerugzetten(r, weergave)));
  useCommando("lijst.later", ...inPalet((r) => acties.later(r, rijen.current.get(r.key)?.querySelector<HTMLElement>(".inul-c-acties") ?? null), () => weergave !== "done"));
  useCommando("lijst.mijnDag", ...inPalet((r) => acties.mijnDag(r), (r) => Boolean(r.pageId && (r.itemOf || r.soorten.herinnering))));
  useCommando("lijst.antwoorden", ...inPalet((r) => acties.antwoorden(r), (r) => Boolean(r.pageId && (r.antwoordOp || r.magReageren))));
  const kiesTabRef = useRef(kiesTab);
  kiesTabRef.current = kiesTab;
  const ongedaanRef = useRef(ongedaan);
  ongedaanRef.current = ongedaan;
  regelsRef.current = regels;
  const weergaveRef = useRef(weergave);
  weergaveRef.current = weergave;

  // --- Weergave -------------------------------------------------------------------------------

  const tabIndex = TABS.findIndex((x) => x.id === weergave);
  const nul = regels !== null && zichtbaar.length === 0 && !fout;

  return (
    <div className="inul">
      {labsRegel && (
        <p className="inul-labs">
          <FlaskConical aria-hidden /> {t("inboxNul.labsRegel")}{" "}
          <Link href="/instellingen">{t("inboxNul.labsInstellingen")}</Link>
        </p>
      )}
      <div className="inul-balk">
        <div className="tabs inul-tabs" role="tablist" aria-label={t("inbox.titel")}>
          {TABS.map((x, i) => (
            <Fragment key={x.id}>
            {i === 3 && <span className="inul-tab-breuk" role="presentation" />}
            <button
              type="button"
              role="tab"
              aria-selected={weergave === x.id}
              tabIndex={weergave === x.id ? 0 : -1}
              className={"tab" + (i === 3 ? " inul-tab-filter" : "")}
              onClick={() => void kiesTab(x.id)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                e.stopPropagation();
                const volgende = TABS[(tabIndex + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
                void kiesTab(volgende.id);
                (e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=tab]")[TABS.indexOf(volgende)])?.focus();
              }}
            >
              {t(x.label)}
              {x.teller && <span className="count">{tellers[x.teller] || ""}</span>}
            </button>
            </Fragment>
          ))}
        </div>
        <span className="inul-gereedschap">
          <button type="button" className={"btn ghost small inul-alles" + (weergave === "todo" && zichtbaar.length > 1 ? "" : " verborgen")} onClick={() => void allesAfhandelen()} tabIndex={weergave === "todo" && zichtbaar.length > 1 ? 0 : -1} aria-hidden={!(weergave === "todo" && zichtbaar.length > 1)}>
            <CheckCheck aria-hidden /> {t("inboxNul.allesAfhandelen")}
          </button>
          <button type="button" className="icon-btn inul-hulp-knop" aria-label={t("inboxNul.hulp.titel")} title={metToets(t("inboxNul.hulp.titel"), "hulp")} onClick={() => setHulp(true)}>
            <Keyboard aria-hidden />
          </button>
        </span>
      </div>

      {weergave === "done" && (
        <label className="inul-zoek">
          <Search aria-hidden />
          <input ref={zoekVeld} type="search" value={zoek} onChange={(e) => setZoek(e.target.value)} placeholder={t("inboxNul.zoeken")} aria-label={t("inboxNul.zoeken")} onKeyDown={(e) => {
            if (e.key === "Escape" || e.key === "ArrowDown") {
              e.preventDefault();
              ga(actief ?? keys[0] ?? null);
            }
          }} />
        </label>
      )}

      {fout && (
        <div className="inul-fout" role="alert">
          <p>{fout}</p>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              setFout(null);
              const r = await laad(weergave, { zoek });
              if (r) {
                setRegels(r.regels);
                setMeer(r.meer);
                ga(r.regels[0]?.key ?? null);
              }
            }}
          >
            {t("inboxNul.opnieuwProberen")}
          </button>
        </div>
      )}

      {!fout && regels === null && (
        <div className="inul-lijst" aria-busy="true" aria-label={t("inboxNul.laden")}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="inul-rij inul-skelet" aria-hidden>
              <span className="inul-c-klap" />
              <span className="inul-c-wie"><Bone w={28} h={28} style={{ borderRadius: 999 }} /></span>
              <span className="inul-c-tekst"><Bone w={`${60 - (i % 3) * 12}%`} h={13} /><Bone w={`${40 + (i % 2) * 14}%`} h={11} /></span>
              <span className="inul-c-bord"><Bone w="70%" h={11} /></span>
              <span className="inul-c-tijd"><Bone w={36} h={11} /></span>
              <span className="inul-c-acties" />
            </div>
          ))}
        </div>
      )}

      {!fout && regels !== null && (
        <div
          ref={lijstRef}
          className="inul-lijst"
          role="grid"
          aria-label={t(TABS[tabIndex].label)}
          aria-rowcount={meer ? -1 : zichtbaar.length}
          tabIndex={-1}
        >
          {weergave === "todo" && zichtbaar.some((r) => r.terug) && <div className="inul-blok-kop" role="presentation">{t("inboxNul.terugVanLater")}</div>}
          {regels.map((r, i) => {
            const eersteGewone = weergave === "todo" && !r.terug && i > 0 && Boolean(regels[i - 1]?.terug);
            return (
              <div key={r.key} role="presentation" className="inul-rij-plek" data-key={r.key}>
                {eersteGewone && <div className="inul-blok-kop" role="presentation">{t("inboxNul.blokTeDoen")}</div>}
                <InboxRij
                  r={r}
                  index={i}
                  weergave={weergave}
                  actief={actief === r.key}
                  uitgeklapt={uitgeklapt === r.key}
                  antwoorden={antwoord === r.key}
                  weg={weg.has(r.key)}
                  acties={acties}
                  rijRef={rijRef}
                />
              </div>
            );
          })}
          {nul && (
            <div className="inul-nul" data-key="nul">
              {weergave === "todo" ? (
                <>
                  <CheckCheck aria-hidden className="inul-nul-icoon" />
                  <h2 ref={leegKop} tabIndex={-1}>{t("inboxNul.nul.titel")}</h2>
                  <p className="inul-nul-regels">
                    {tellers.later > 0 && tellers.eersteTerug && (
                      <button type="button" className="link-btn" onClick={() => void kiesTab("later")}>
                        {tellers.later === 1 ? t("inboxNul.nul.later1", { wanneer: kortMoment(tellers.eersteTerug) }) : t("inboxNul.nul.laterN", { n: tellers.later, wanneer: kortMoment(tellers.eersteTerug) })}
                      </button>
                    )}
                    {tellers.later > 0 && vandaag ? <span aria-hidden> · </span> : null}
                    {vandaag ? (
                      <Link href="/mijn-werk">{vandaag === 1 ? t("inboxNul.nul.vandaag1") : t("inboxNul.nul.vandaagN", { n: vandaag })}</Link>
                    ) : vandaag === 0 ? (
                      <span>{t("inboxNul.nul.vandaagGeen")}</span>
                    ) : (
                      <span className="inul-nul-plek" aria-hidden />
                    )}
                  </p>
                </>
              ) : (
                <h2 ref={leegKop} tabIndex={-1} className="inul-leeg-tekst">
                  {zoek ? t("inboxNul.leeg.zoek", { zoek }) : t(LEEG[weergave])}
                </h2>
              )}
            </div>
          )}
        </div>
      )}

      {!fout && regels !== null && meer && (
        <button type="button" className="btn ghost small inul-meer-laden" onClick={() => void meerLaden()} disabled={ladenMeer}>
          {t("inboxNul.meerLaden")}
        </button>
      )}

      {later && (
        <LaterKiezer
          anker={later.anker}
          titel={regelTitel(later.regel)}
          deadline={later.regel.deadline}
          onKies={(tot, ofEerder) => kiesLater(later.regel, tot, ofEerder)}
          onSluit={() => {
            const k = later.regel.key;
            setLater(null);
            ga(k);
          }}
        />
      )}
      {hulp && (
        <ToetsenHulp
          onSluit={() => {
            setHulp(false);
            ga(actief);
          }}
        />
      )}
    </div>
  );
}
