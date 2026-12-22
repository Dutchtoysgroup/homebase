"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { commando, metLabs, toetsVan, toonToets, voorOverzicht, zoekToets, type CommandoScope } from "@/lib/commandos";
import { useLabs } from "./Labs";
import { isTextField } from "@/lib/undo-stack";
import { t, type TekstKey } from "@/lib/teksten";

/**
 * De toetsenlaag van de hele werkplek (F4). Eén luisteraar voor alle sneltoetsen uit het register
 * (src/lib/commandos.ts):
 * - Een scherm zet zijn scope aan met `useToetsScope("mijn-werk")` en geeft zijn uitvoering met
 *   `useCommando("lijst.afhandelen", run)`. De laatst aangemelde uitvoering wint, zodat een venster boven een lijst
 *   de toetsen krijgt.
 * - Een commando met `href` en zonder eigen uitvoering gaat naar die plek ("g m" naar Mijn werk).
 * - Een letter zonder Ctrl/Cmd werkt nooit in een tekstveld.
 * - Wie de toets zelf al afhandelt en `preventDefault` doet (de bestaande handlers in Notities en Inbox naar nul),
 *   gaat voor: de laag luistert op window, dus na de handlers op document.
 * - `?` opent het overzicht van wat hier kan; het event "homebase:toetsen" ook (desktopmenu, Ctrl+K).
 */

type Uitvoering = { run: (e?: KeyboardEvent) => void | boolean; enabled: () => boolean; kan: () => boolean };

const uitvoeringen = new Map<string, Uitvoering[]>();
const actieveScopes = new Map<CommandoScope, number>([["overal", 1]]);
const luisteraars = new Set<() => void>();
let versie = 0;

function gewijzigd() {
  versie++;
  for (const l of luisteraars) l();
}

function scopesNu(): Set<CommandoScope> {
  return new Set([...actieveScopes].filter(([, n]) => n > 0).map(([s]) => s));
}

/** ⌘ op een Mac (en iPad), Ctrl elders. */
export function opMac(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/**
 * Zet een scope aan zolang het component staat. Meerdere schermen kunnen dezelfde scope aanzetten.
 * Voorbeeld: `useToetsScope("lijst"); useToetsScope("mijn-werk");`
 */
export function useToetsScope(scope: CommandoScope, aan = true) {
  useEffect(() => {
    if (!aan) return;
    actieveScopes.set(scope, (actieveScopes.get(scope) ?? 0) + 1);
    gewijzigd();
    return () => {
      actieveScopes.set(scope, (actieveScopes.get(scope) ?? 1) - 1);
      gewijzigd();
    };
  }, [scope, aan]);
}

/**
 * De uitvoering van een commando uit het register voor dit scherm. `run` krijgt de toetsaanslag; geeft hij `false`
 * terug, dan telt de toets als niet afgehandeld (de browser doet dan het gewone). Met `enabled` kun je hem tijdelijk
 * uitzetten zonder af te melden. `kan`: is er nu iets om het op te doen (bijvoorbeeld een regel met de focus)? Alleen
 * voor Ctrl+K, zodat daar geen actie staat die niets doet; de toets zelf beslist in `run`.
 */
export function useCommando(id: string, run: (e?: KeyboardEvent) => void | boolean, opts: { enabled?: boolean; kan?: () => boolean } = {}) {
  const ref = useRef(run);
  ref.current = run;
  const aan = useRef(opts.enabled ?? true);
  aan.current = opts.enabled ?? true;
  const kan = useRef(opts.kan);
  kan.current = opts.kan;
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" && !commando(id)) console.warn(`Onbekend commando: ${id}`);
    const u: Uitvoering = { run: (e) => ref.current(e), enabled: () => aan.current, kan: () => kan.current?.() ?? true };
    const lijst = uitvoeringen.get(id) ?? [];
    uitvoeringen.set(id, [...lijst, u]);
    gewijzigd();
    return () => {
      uitvoeringen.set(id, (uitvoeringen.get(id) ?? []).filter((x) => x !== u));
      gewijzigd();
    };
  }, [id]);
}

/** Voer een commando uit zoals de toets het zou doen (voor Ctrl+K en het desktopmenu). Geeft true als het lukte. */
export function voerUit(id: string, navigeer?: (href: string) => void): boolean {
  const eigen = [...(uitvoeringen.get(id) ?? [])].reverse().find((u) => u.enabled());
  if (eigen) return eigen.run() !== false;
  if (id === "hulp.toetsen") {
    window.dispatchEvent(new Event("homebase:toetsen"));
    return true;
  }
  if (id === "hulp.palet") {
    window.dispatchEvent(new Event("homebase:search"));
    return true;
  }
  const href = commando(id)?.href;
  if (href && navigeer) {
    navigeer(href);
    return true;
  }
  return false;
}

/** Heeft dit scherm nu een eigen uitvoering voor het commando? (Voor het ?-overzicht: alleen toetsen die hier werken.) */
export function heeftUitvoering(id: string): boolean {
  return (uitvoeringen.get(id) ?? []).some((u) => u.enabled());
}

/** Doet het commando nu ook echt iets? (Voor Ctrl+K: afvinken alleen als er een regel gekozen is.) */
export function kanNu(id: string): boolean {
  const eigen = [...(uitvoeringen.get(id) ?? [])].reverse().find((u) => u.enabled());
  return Boolean(eigen?.kan());
}

function abonneer(l: () => void) {
  luisteraars.add(l);
  return () => void luisteraars.delete(l);
}

/** De actieve scopes, voor schermen die erop willen reageren (het ?-overzicht). */
export function useActieveScopes(): Set<CommandoScope> {
  useSyncExternalStore(abonneer, () => versie, () => 0);
  return scopesNu();
}

const REEKS_MS = 1200;

/** De luisteraar en het ?-overzicht. Eén keer in de layout van de werkplek. */
export function ToetsenLaag() {
  const router = useRouter();
  const [overzicht, setOverzicht] = useState(false);
  const reeks = useRef<{ toetsen: string[]; tijd: number }>({ toetsen: [], tijd: 0 });

  useEffect(() => {
    const open = () => setOverzicht(true);
    window.addEventListener("homebase:toetsen", open);
    return () => window.removeEventListener("homebase:toetsen", open);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const mac = opMac();
      const toets = toetsVan(e, mac);
      if (!toets) return;
      // Letters, cijfers en tekens zonder Ctrl/Cmd: nooit in een tekstveld of als er een venster met eigen toetsen open is.
      // Ook niet in een keuzelijst: daar zoeken letters (en de pijltjes) een keuze op.
      if (!toets.startsWith("mod+") && (isTextField(e.target) || (e.target as HTMLElement | null)?.closest?.("select"))) return;
      // Ctrl+Z en Ctrl+K hebben al hun eigen luisteraar (UndoLayer, CommandPalette); die laten we met rust.
      if (toets === "mod+z" || toets === "mod+k") return;
      const nu = Date.now();
      const vorige = nu - reeks.current.tijd < REEKS_MS ? reeks.current.toetsen : [];
      const scopes = scopesNu();
      let poging = [...vorige, toets];
      let gevonden = zoekToets(poging, scopes);
      if (!gevonden.match && !gevonden.prefix && vorige.length) {
        poging = [toets];
        gevonden = zoekToets(poging, scopes);
      }
      reeks.current = gevonden.prefix && !gevonden.match ? { toetsen: poging, tijd: nu } : { toetsen: [], tijd: 0 };
      if (gevonden.prefix && !gevonden.match) {
        e.preventDefault();
        return;
      }
      const c = gevonden.match;
      if (!c) return;
      const eigen = [...(uitvoeringen.get(c.id) ?? [])].reverse().find((u) => u.enabled());
      if (eigen) {
        if (eigen.run(e) !== false) e.preventDefault();
        return;
      }
      if (c.id === "hulp.toetsen") {
        e.preventDefault();
        setOverzicht((o) => !o);
        return;
      }
      // Alleen commando's van de hele werkplek gaan vanzelf naar hun plek; lijsttoetsen zonder uitvoering doen niets.
      if (c.href && c.scopes.includes("overal")) {
        e.preventDefault();
        router.push(c.href);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return overzicht ? <ToetsenOverzicht onSluit={() => setOverzicht(false)} /> : null;
}

const GROEP_KOP: Record<string, TekstKey> = {
  lijst: "commando.groep.lijst",
  maak: "commando.groep.maak",
  ga: "commando.groep.ga",
  bewerk: "commando.groep.bewerk",
  hulp: "commando.groep.hulp",
};

/** Het overzicht onder ?: wat hier kan, per groep. Esc of ? sluit. In de stijl van het Inbox-overzicht. */
function ToetsenOverzicht({ onSluit }: { onSluit: () => void }) {
  const scopes = useActieveScopes();
  const labs = useLabs();
  const sluit = useRef<HTMLButtonElement>(null);
  const mac = opMac();
  useEffect(() => {
    const terug = document.activeElement as HTMLElement | null;
    sluit.current?.focus();
    const toets = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        e.stopPropagation();
        onSluit();
      }
    };
    document.addEventListener("keydown", toets, true);
    return () => {
      document.removeEventListener("keydown", toets, true);
      terug?.focus?.();
    };
  }, [onSluit]);

  return createPortal(
    <div className="inul-hulp-achter" onMouseDown={(e) => e.target === e.currentTarget && onSluit()}>
      <div className="inul-hulp toetsen-overzicht" role="dialog" aria-modal="true" aria-label={t("commando.overzicht.titel")}>
        <header>
          <h2>{t("commando.overzicht.titel")}</h2>
          <button ref={sluit} type="button" className="icon-btn" aria-label={t("commando.overzicht.sluiten")} title={t("commando.overzicht.sluiten")} onClick={onSluit}>
            <X aria-hidden />
          </button>
        </header>
        {voorOverzicht(scopes, heeftUitvoering).map(({ groep, commandos }) => (
          <section key={groep}>
            <h3>{t(GROEP_KOP[groep])}</h3>
            <dl>
              {metLabs(commandos, labs).map((c) => (
                <div key={c.id}>
                  <dt>
                    {c.toetsen!.map((k, i) => (
                      <span key={k} className="toets-keuze">
                        {i > 0 && <span className="muted"> {t("commando.overzicht.of")} </span>}
                        {toonToets(k, mac).map((d, j) => (
                          <kbd key={j}>{d}</kbd>
                        ))}
                      </span>
                    ))}
                  </dt>
                  <dd>{t(c.label)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="muted">{t("commando.overzicht.muis")}</p>
      </div>
    </div>,
    document.body,
  );
}
