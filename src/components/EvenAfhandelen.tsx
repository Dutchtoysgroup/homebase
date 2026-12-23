"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronLeft, CircleCheck, Clock, CornerDownRight, ListChecks, PanelRight, SkipForward } from "lucide-react";
import { archiveRowAction, completeNoteTask, completionCheck, rescheduleMyWork, setReminderAction, unarchiveRowAction, undoCompleteNoteTask, updateMyWork } from "@/app/actions";
import { afhandelStapelAction, handelAfAction, herstelAction, zetOpLaterAction, type InboxResultaat } from "@/app/inbox-actions";
import { announceRowsChanged } from "@/components/database/useDatabase";
import { FinishPanel, type Choice, type FinishChoices } from "@/components/FinishPanel";
import { regelTekst, regelTitel } from "@/components/inbox/InboxRij";
import { openRegel } from "@/components/inbox/open-regel";
import { openItem } from "@/components/ItemPanel";
import { useLab } from "@/components/Labs";
import { WorkspaceLink } from "@/components/Preload";
import { VerzoekBijMelding } from "@/components/TeamVerzoekKnoppen";
import { showToast } from "@/components/Toast";
import { offerUndo } from "@/components/UndoLayer";
import { useVegen } from "@/components/useVegen";
import type { Stapel } from "@/lib/afhandelen";
import { ververs, type Kaart } from "@/lib/afhandelen-model";
import { dagInfo, formatDay } from "@/lib/datum";
import { laterOp, metVervangt } from "@/lib/herinnering-tekst";
import { geleden, kortMoment, laterKeuzes, lokaal, terugReden, type LaterKeuze } from "@/lib/inbox-nul-model";
import type { MeldingStand } from "@/lib/inbox-nul";
import { announceNotificationsRead } from "@/lib/notification-events";
import { t } from "@/lib/teksten";

/**
 * Even afhandelen (Labs, `mobiel-duim`; MOB-13): één kaart tegelijk met wat op jou wacht, en drie grote knoppen onder je
 * duim. Dezelfde motor als de Inbox en Doorlopen: meteen de volgende kaart, de server volgt, en elke stap is terug te
 * draaien. Bij nieuws raakt Afhandelen alleen je melding; bij werk vinkt Gedaan het echt af.
 */
const MAX_NIEUWS = 4;
const naam = (k: Kaart) => (k.taak ? k.taak.title || t("item.naamloos") : regelTitel(k.regel!));
const goed = async (p: Promise<{ ok: boolean; error?: string }>) => {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
};
const goedInbox = async <T extends object>(p: Promise<InboxResultaat<T>>) => {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
  return r;
};

export function EvenAfhandelen({ initial, today }: { initial: Stapel; today: string }) {
  const router = useRouter();
  const paneel = useSearchParams().get("item");
  const [kaarten, setKaarten] = useState(initial.kaarten);
  const [meer, setMeer] = useState(initial.meer);
  const [weg, setWeg] = useState<ReadonlySet<string>>(() => new Set());
  const [over, setOver] = useState<ReadonlySet<string>>(() => new Set());
  const [later, setLater] = useState<LaterKeuze[] | null>(null);
  const [vraag, setVraag] = useState<{ message: string | null; choices: FinishChoices } | null>(null);
  const [laden, setLaden] = useState(false);
  const bezig = useRef(new Set<string>());
  const lijst = useRef<HTMLDivElement>(null);
  const kop = useRef<HTMLHeadingElement>(null);

  const kaart = kaarten.find((k) => !weg.has(k.key) && !over.has(k.key)) ?? null;
  const gehad = kaarten.filter((k) => weg.has(k.key) || over.has(k.key)).length;
  const key = kaart?.key ?? null;
  const nuKey = useRef(key);
  nuKey.current = key;

  // Een andere kaart: open keuzes dicht, en de focus op de titel, zodat een schermlezer hem voorleest.
  const eerste = useRef(true);
  useEffect(() => {
    setLater(null);
    setVraag(null);
    if (!eerste.current) kop.current?.focus({ preventScroll: true });
    eerste.current = false;
  }, [key]);

  // De kaart van een pushmelding staat vooraan; daarna hoort het adres bij de stapel, niet meer bij die ene melding.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("kaart")) return;
    url.searchParams.delete("kaart");
    window.history.replaceState(null, "", url);
  }, []);

  const haal = useCallback(async () => {
    const r = await afhandelStapelAction().catch(() => null);
    if (!r?.ok) return false;
    setMeer(r.meer);
    setKaarten((nu) => {
      const s = ververs(nu, r.kaarten, bezig.current);
      setWeg(s.weg);
      return s.kaarten;
    });
    return true;
  }, []);

  // Terug van een geopend item, of na een tijdje weg: wat daar al klaar is, hoeft hier niet meer.
  const vorigPaneel = useRef(paneel);
  useEffect(() => {
    const was = vorigPaneel.current;
    vorigPaneel.current = paneel;
    if (was && !paneel) void haal();
  }, [paneel, haal]);
  useEffect(() => {
    let sinds = 0;
    const zicht = () => {
      if (document.visibilityState === "hidden") sinds = Date.now();
      else if (sinds && Date.now() - sinds > 30_000) void haal();
    };
    document.addEventListener("visibilitychange", zicht);
    return () => document.removeEventListener("visibilitychange", zicht);
  }, [haal]);

  const zetTerug = (k: Kaart) => {
    setWeg((s) => new Set([...s].filter((x) => x !== k.key)));
    setOver((s) => new Set([...s].filter((x) => x !== k.key)));
    setKaarten((nu) => (nu.some((x) => x.key === k.key) ? nu : [k, ...nu]));
  };

  /** Meteen de volgende kaart; `stuur` doet het werk en geeft de tekst en hoe het terug te draaien is. */
  const doe = async (k: Kaart, stuur: () => Promise<{ tekst: string; terug: () => Promise<void> }>) => {
    bezig.current.add(k.key);
    setWeg((s) => new Set(s).add(k.key));
    try {
      const r = await stuur();
      offerUndo(r.tekst, {
        label: t("afhandelen.teruggezet", { titel: naam(k) }),
        scope: "afhandelen",
        run: async () => {
          await r.terug();
          zetTerug(k);
          return { restored: 1, skipped: 0 };
        },
      });
    } catch (e) {
      zetTerug(k);
      const reden = e instanceof Error && e.message && !("digest" in e) && !/fetch|server/i.test(e.message) ? `: ${e.message}` : "";
      showToast(t("inboxNul.nietOpgeslagen") + reden, { error: true, action: { label: t("inboxNul.opnieuw"), run: () => void doe(k, stuur) } });
    } finally {
      bezig.current.delete(k.key);
    }
  };

  /** De melding(en) van deze kaart op gelezen of op later; geeft de standen om terug te zetten. */
  const meldingen = async (k: Kaart, l?: { tot: string }): Promise<MeldingStand[]> => {
    if (!k.regel) return [];
    const doel = { ids: k.regel.ids };
    const r = await goedInbox(l ? zetOpLaterAction(doel, { tot: l.tot, ofEerder: true }) : handelAfAction(doel));
    announceNotificationsRead(r.standen.length || 1);
    return r.standen;
  };
  const meldingenTerug = async (standen: MeldingStand[]) => {
    if (!standen.length) return;
    await goedInbox(herstelAction(standen));
    announceNotificationsRead(1);
  };
  /**
   * Hoort er een herinnering bij het werk, dan gaat die melding mee. Lukt alleen dat niet, dan is het werk zelf toch
   * gedaan: de melding blijft dan gewoon in de Inbox staan.
   */
  const meldingErbij = (k: Kaart) => meldingen(k).catch(() => [] as MeldingStand[]);

  const rondAf = (k: Kaart, optie?: Choice & { closed?: boolean }) => doe(k, async () => {
    const taak = k.taak!;
    const r = await completeNoteTask(taak.id, optie?.id);
    const standen = await meldingErbij(k);
    announceRowsChanged();
    const titel = naam(k);
    return {
      tekst: optie?.closed ? t("afvinken.gezet", { titel, status: optie.name }) : t(r.next ? "afhandelen.gedaanHerhaalt" : "afhandelen.gedaan", { titel }),
      terug: async () => {
        await undoCompleteNoteTask(taak.id, r.undo);
        await meldingenTerug(standen);
        announceRowsChanged();
      },
    };
  });

  const archiveer = (k: Kaart) => doe(k, async () => {
    const r = await archiveRowAction(k.taak!.id);
    const standen = await meldingErbij(k);
    announceRowsChanged();
    return {
      tekst: t("afvinken.gearchiveerd", { titel: naam(k) }),
      terug: async () => {
        await unarchiveRowAction(k.taak!.id, r.previousGroupId);
        await meldingenTerug(standen);
        announceRowsChanged();
      },
    };
  });

  /** Gedaan of Afhandelen. Bij een item eerst vragen als dat ook anderen raakt of er meer klaar-statussen zijn (R38). */
  const klaar = async (k: Kaart) => {
    if (!k.taak) {
      return doe(k, async () => {
        const standen = await meldingen(k);
        return { tekst: t("inboxNul.afgehandeld"), terug: () => meldingenTerug(standen) };
      });
    }
    if (k.taak.kind === "item") {
      setLaden(true);
      const c = await completionCheck(k.taak.id).catch(() => null);
      setLaden(false);
      if (nuKey.current !== k.key) return;
      if (!c) return showToast(t("inboxNul.nietOpgeslagen"), { error: true, action: { label: t("inboxNul.opnieuw"), run: () => void klaar(k) } });
      if (c.message || c.choices.done.length > 1) {
        setLater(null);
        return setVraag({ message: c.message, choices: c.choices });
      }
    }
    void rondAf(k);
  };

  /** Later: nieuws komt dan terug in je Inbox, een eigen to-do krijgt die dag, en bij een item krijg jij een herinnering. */
  const kiesLater = (k: Kaart, keuze: LaterKeuze) => doe(k, async () => {
    const taak = k.taak;
    if (!taak) {
      const standen = await meldingen(k, keuze);
      return { tekst: t("inboxNul.opLater", { wanneer: kortMoment(keuze.tot) }), terug: () => meldingenTerug(standen) };
    }
    const dag = lokaal(new Date(keuze.tot)).dag;
    const inZin = { titel: naam(k), dag: formatDay(dag, { today, inZin: true }) };
    if (taak.kind === "todo") {
      await goed(rescheduleMyWork(taak.id, dag));
      const standen = await meldingErbij(k);
      announceRowsChanged();
      return {
        tekst: t("verzetten.gezet", inZin),
        terug: async () => {
          await goed(taak.day ? rescheduleMyWork(taak.id, taak.day) : updateMyWork(taak.id, { deadline: null }));
          await meldingenTerug(standen);
          announceRowsChanged();
        },
      };
    }
    await goed(setReminderAction(taak.id, laterOp(dag)));
    const standen = await meldingErbij(k);
    return {
      tekst: metVervangt(t("dagstart.laterGezet", inZin), [taak.reminder], laterOp(dag), today),
      terug: async () => {
        await goed(setReminderAction(taak.id, taak.reminder ?? null));
        await meldingenTerug(standen);
      },
    };
  });

  const vraagLater = (k: Kaart) => {
    setVraag(null);
    // Bij werk gaat het om dagen; "later vandaag" heeft dan geen betekenis.
    setLater(laterKeuzes(new Date(), k.taak ? (k.taak.kind === "item" ? k.taak.day : null) : k.regel?.deadline).filter((x) => !k.taak || x.key !== "vandaag"));
  };
  /** Achter de keuze: bij nieuws het tijdstip, bij werk de datum. Achter Morgen niet nog eens "morgen". */
  const wanneer = (k: Kaart, x: LaterKeuze) => {
    const l = lokaal(new Date(x.tot));
    if (!k.taak) return x.key === "morgen" ? l.tijd.replace(/^0/, "") : x.wanneer;
    return x.key === "morgen" ? "" : formatDay(l.dag, { today, inZin: true });
  };
  const openen = (k: Kaart) => (k.taak ? openItem(k.taak.id) : openRegel(k.regel!, (href) => router.push(href)));
  const magKlaar = (k: Kaart) => !k.taak || k.taak.canEdit;
  const magLater = (k: Kaart) => !k.taak || k.taak.kind === "item" || k.taak.canEdit;
  const klaarLabel = (k: Kaart) => t(k.taak ? "afhandelen.knopGedaan" : "inboxNul.afhandelen");

  // De melding met Ongedaan maken staat boven de balk met knoppen, ook als die hoger wordt (Later, Afronden als).
  const onder = useRef<HTMLDivElement>(null);
  const heeftKaart = Boolean(kaart);
  useEffect(() => {
    const el = onder.current;
    if (!el) return;
    const wortel = document.documentElement;
    const o = new ResizeObserver(() => wortel.style.setProperty("--afh-onder", `${el.offsetHeight}px`));
    o.observe(el);
    return () => {
      o.disconnect();
      wortel.style.removeProperty("--afh-onder");
    };
  }, [heeftKaart]);

  // Dezelfde veegtaal als in de lijsten: rechts afhandelen, links later.
  useVegen(lijst, {
    aan: useLab("mobiel-duim"),
    rij: ".afh-kaart",
    actie: (_rij, richting) => {
      if (!kaart || vraag || later || laden) return null;
      if (richting === "links") return magLater(kaart) ? { label: t("inboxNul.later"), run: () => vraagLater(kaart) } : null;
      return magKlaar(kaart) ? { label: klaarLabel(kaart), run: () => void klaar(kaart) } : null;
    },
  });

  return (
    <div className="afh-stapel" ref={lijst}>
      {kaarten.length > 0 && (
        <div className="afh-stand">
          <progress className="mw-walk-balk" max={kaarten.length} value={gehad} aria-label={t("dagstart.voortgang")} />
          {kaart && <span className="muted" aria-live="polite">{t("dagstart.stap", { n: gehad + 1, totaal: kaarten.length })}</span>}
          {kaart && <button type="button" className="btn ghost small" onClick={() => setOver((s) => new Set(s).add(kaart.key))}><SkipForward aria-hidden /> {t("dagstart.knopOverslaan")}</button>}
        </div>
      )}
      {kaart ? (
        <>
          <section key={kaart.key} className="afh-kaart" aria-labelledby="afh-kop">
            <KaartInhoud kaart={kaart} today={today} kop={kop} onVerzoek={() => void haal()} />
          </section>
          <div className="afh-onder" ref={onder}>
            {vraag ? (
              <FinishPanel title={naam(kaart)} message={vraag.message} choices={vraag.choices}
                onDone={(o) => void rondAf(kaart, o ?? undefined)} onClose={(o) => void rondAf(kaart, { ...o, closed: true })}
                onArchive={() => void archiveer(kaart)} onCancel={() => setVraag(null)} />
            ) : later ? (
              <div className="afh-later" role="group" aria-label={t("inboxNul.later.titel", { titel: naam(kaart) })}>
                <p className="muted">{t(!kaart.taak ? "inboxNul.later.kop" : kaart.taak.kind === "todo" ? "afhandelen.laterTodo" : "afhandelen.laterItem")}</p>
                {later.map((x) => (
                  <button key={x.key} type="button" className="btn" onClick={() => void kiesLater(kaart, x)}>{x.label} <span className="muted">{wanneer(kaart, x)}</span></button>
                ))}
                <button type="button" className="btn ghost" onClick={() => setLater(null)}><ChevronLeft aria-hidden /> {t("afhandelen.terug")}</button>
              </div>
            ) : (
              <div className="afh-knoppen">
                {magKlaar(kaart) && <button type="button" className="btn primary" disabled={laden} onClick={() => void klaar(kaart)}><Check aria-hidden /> {klaarLabel(kaart)}</button>}
                {magLater(kaart) && <button type="button" className="btn" disabled={laden} onClick={() => vraagLater(kaart)}><Clock aria-hidden /> {t("inboxNul.later")}</button>}
                <button type="button" className="btn" onClick={() => openen(kaart)}><PanelRight aria-hidden /> {t("inboxNul.openen")}</button>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="empty-state afh-klaar">
          <CircleCheck aria-hidden />
          <h2 ref={kop} tabIndex={-1}>{t(over.size ? "afhandelen.einde" : kaarten.length ? "afhandelen.klaar" : "afhandelen.leeg")}</h2>
          {over.size > 0 && <button type="button" className="btn" onClick={() => setOver(new Set())}>{t(over.size === 1 ? "afhandelen.overgeslagenEen" : "afhandelen.overgeslagen", { n: over.size })}</button>}
          {meer && <button type="button" className="btn" disabled={laden} onClick={async () => { setLaden(true); if (!(await haal())) showToast(t("inboxNul.fout"), { error: true }); setLaden(false); }}>{t("afhandelen.meer")}</button>}
          <WorkspaceLink href="/mijn-werk" className="btn primary"><ListChecks aria-hidden /> {t("dagstart.naarMijnWerk")}</WorkspaceLink>
        </div>
      )}
    </div>
  );
}

function KaartInhoud({ kaart, today, kop, onVerzoek }: { kaart: Kaart; today: string; kop: React.RefObject<HTMLHeadingElement | null>; onVerzoek: () => void }) {
  const { taak, regel } = kaart;
  const titel = <h2 id="afh-kop" ref={kop} tabIndex={-1}>{naam(kaart)}</h2>;
  if (taak) {
    const dag = taak.day ? dagInfo(taak.day, { today, time: taak.time }) : null;
    return (
      <>
        <p className="afh-waar muted">{taak.kind === "todo" ? taak.listName ?? t("afhandelen.eigenTodo") : `${taak.databaseTitle}${taak.groupName ? ` · ${taak.groupName}` : ""}`}</p>
        {titel}
        {taak.parentTitle && <p className="afh-onderdeel muted"><CornerDownRight aria-hidden /> {taak.parentTitle}</p>}
        <p className="afh-feiten">
          {dag && <span className={taak.day! < today ? "mw-walk-laat" : ""}>{dag.text}</span>}
          {taak.kind === "item" && taak.statusName && <span className={`chip c-${taak.statusColor ?? "gray"}`}>{taak.statusName}</span>}
          {regel && !dag && <span>{t("afhandelen.herinnering")}</span>}
        </p>
        <p className="muted afh-uitleg">{t(taak.kind === "todo" ? "dagstart.uitlegTodo" : "afhandelen.uitlegItem")}</p>
      </>
    );
  }
  const r = regel!;
  const rest = r.ids.length - Math.min(r.meldingen.length, MAX_NIEUWS);
  const verzoek = r.meldingen.find((n) => n.kind === "teamRequest");
  return (
    <>
      <p className="afh-waar muted">{r.bord ?? t("onderbalk.inbox")}</p>
      {titel}
      {r.terug && <p className="afh-onderdeel muted"><Clock aria-hidden /> {terugReden(r.terug)}</p>}
      <ul className="inul-gebeurtenissen">
        {r.meldingen.slice(0, MAX_NIEUWS).map((n) => {
          const d = regelTekst(n);
          const Icon = d.icon;
          return (
            <li key={n.id} className={n.read ? "" : "ongelezen"}>
              <Icon aria-hidden className="inul-geb-icoon" />
              <span className="inul-geb-tekst">{d.text}</span>
              <time dateTime={n.createdAt}>{geleden(n.createdAt)}</time>
            </li>
          );
        })}
      </ul>
      {rest > 0 && <p className="muted afh-uitleg">{t("inboxNul.nogMeer", { n: rest })}</p>}
      {verzoek && <VerzoekBijMelding n={verzoek} onKlaar={onVerzoek} />}
    </>
  );
}

/** De ingang op een telefoon, in de Inbox en Mijn werk. Zonder Labs, of zonder iets wat wacht, is hij er niet. */
export function AfhandelenKnop({ n }: { n: number }) {
  const aan = useLab("mobiel-duim");
  if (!aan || n < 1) return null;
  return <WorkspaceLink href="/afhandelen" className="btn afh-ingang"><ListChecks aria-hidden /> {t("afhandelen.titel")}</WorkspaceLink>;
}
