import type { PropValue } from "./db-model";
import { t } from "./teksten";
import { APP_UNDO_LIMIT, combineSteps, forgetChange, pushStep, takeNext, type UndoConflict, type UndoOutcome, type UndoStep } from "./undo-model";

/**
 * Eén ongedaan-maken-laag voor de hele app (docs/ux-visie.md 3.1, bouwsteen F3; FU-2, MW-9, IB-11, BO-7).
 *
 * Er is één stapel per tabblad (deze module leeft per tabblad in de browser). Elke actie die terug kan, zet er één stap
 * op: een label (wat er na terugdraaien in de melding staat, altijd via `t()`), een functie die terugdraait, een scope
 * (het scherm waar de stap bij hoort) en de tijd. De melding toont de laatste stap met "Ongedaan maken"; de stapel
 * blijft bestaan als de melding weg is. Ctrl+Z / Cmd+Z buiten tekstvelden pakt altijd de laatste stap, waar je ook bent;
 * de knop in een melding precies de stap van die melding. Het pure model (samenvoegen, samengestelde stappen, de
 * conflictregel) staat in `undo-model.ts`; toetsen, meldingen en de desktop-brug in `src/components/UndoLayer.tsx`.
 *
 * ## API (klein gehouden; ook voor sync-queue.ts en de server-kant)
 *
 * Vanuit een scherm (client):
 * ```ts
 * import { offerUndo, rememberUndo, undoBatch, useUndoScope } from "@/components/UndoLayer";
 *
 * // 1. Eén stap erop en meteen een melding met de knop "Ongedaan maken" (de knop draait precies deze stap terug):
 * offerUndo(t("mijnWerk.afgevinkt", { titel }), {
 *   label: t("ongedaan.mijnWerk.afvinken", { titel }),   // na terugdraaien in de melding
 *   scope: "mijn-werk",
 *   run: async () => { await undoCompleteNoteTask(id, r.undo); return { restored: 1, skipped: 0, reload: true }; },
 * });
 *
 * // 2. Alleen op de stapel (geen melding), bijvoorbeeld omhoog/omlaag in Mijn dag. Geeft het id van de stap terug.
 * const stepId = rememberUndo({ label, scope, run });
 *
 * // 3. Meer wijzigingen als één stap (bulk, plakken, een item met subitems): alles wat `fn` synchroon op de stapel
 * //    zou zetten, wordt samen één stap. `bucket` mag daarna nog groeien (items die de server pas later maakt).
 * const { stepId, bucket } = undoBatch(t("ongedaanBord.bulk", { n }), () => { ... });
 *
 * // 4. Het scherm zelf: zolang het open is, laadt het opnieuw na terugdraaien (`reload`), en stappen met
 * //    `needsScope` krijgen `live` mee. Is het scherm dicht, dan zijn die stappen verlopen.
 * useUndoScope("mijn-werk", { reload: () => reload() });
 * ```
 *
 * Wat `run` teruggeeft (`UndoOutcome`): `restored` en `skipped` (aantal waarden; `skipped` > 0 geeft de melding "wat
 * intussen weer gewijzigd was, is niet teruggezet"), en `reload` om het scherm van de scope daarna opnieuw te laden.
 * Gooit `run` een fout, dan komt de stap terug op de stapel en verschijnt "Terugdraaien is niet gelukt · Opnieuw".
 *
 * Regels voor een goede stap:
 * - Eén handeling van de gebruiker = één stap. Geen stap voor iets wat niet lukte (of gebruik `isEmpty`).
 * - De conflictregel: zet alleen terug wat nog is wat jij achterliet (`revertPatch` in undo-model.ts). Wat een collega
 *   intussen veranderde, blijft staan en telt als `skipped`.
 * - `needsScope: true` alleen als terugdraaien echt het open scherm nodig heeft (vergelijken met wat er nu staat). Zo'n
 *   stap is verlopen zolang dat scherm dicht is: Ctrl+Z haalt hem dan van de stapel met een korte melding en draait bij
 *   die keer niets anders terug. Komt het scherm terug (zelfde scope), dan werkt de stap weer.
 * - Een stap die alleen de server nodig heeft (terugzetten uit de prullenbak, meldingen terug op ongelezen), werkt ook
 *   als je intussen naar een ander scherm ging: Ctrl+Z pakt altijd je laatste stap.
 */

export type { UndoOutcome, UndoStep } from "./undo-model";

/** Een stap om op de stapel te zetten; id en tijd komen er vanzelf bij. */
export type NewUndoStep = Omit<UndoStep, "id" | "at">;
/**
 * Waar een nieuwe stap heen gaat: `false` nergens (zelf al een stap terugdraaien), een lijst om er later één stap van
 * te maken (`batch`), of (niets) de stapel.
 */
export type UndoTarget = false | UndoStep[];

/** Wat een scherm aanbiedt zolang het open is. */
export interface UndoScopeHandlers {
  /** Na terugdraaien van een stap met `reload`: het scherm opnieuw laden. */
  reload?: () => unknown;
  /** Terugdraaien mislukte: bijvoorbeeld een foutregel tonen en opnieuw laden. */
  onError?: () => unknown;
  /** Wordt aan `run` meegegeven (voor stappen die het open scherm nodig hebben). */
  live?: unknown;
}

/**
 * Hoe terugdraaien afliep. `done`: helemaal; `partial`: deels (conflictregel); `conflict`: niets, alles was intussen
 * gewijzigd; `expired`: het scherm van de stap is niet meer open; `none`: niets op de stapel; `missing`: de stap van
 * deze knop is al teruggedraaid; `error`: het lukte niet (de stap staat weer op de stapel).
 */
export type UndoStatus = "done" | "partial" | "conflict" | "expired" | "none" | "missing" | "error";
export interface UndoResult {
  status: UndoStatus;
  /** De tekst voor de melding. */
  text: string;
  /** Het id van de stap (bij `error`: om het nog eens te proberen). */
  stepId: string | null;
  /** Bij `partial` en `conflict`: het eerste veld dat bleef staan, om te laten zien wie het wijzigde. */
  conflict?: UndoConflict;
  /** De beschrijving van de stap zelf, zonder wat er niet lukte. */
  label?: string;
}

let seq = 0;
const newStepId = () => `u${Date.now().toString(36)}${(++seq).toString(36)}`;

export class UndoStack {
  private steps: UndoStep[] = [];
  private collecting: UndoStep[] | null = null;
  private scopes = new Map<string, Set<UndoScopeHandlers>>();
  private listeners = new Set<() => void>();

  constructor(private readonly opts: { limit?: number; now?: () => number } = {}) {}

  private now() {
    return this.opts.now?.() ?? Date.now();
  }

  private changed() {
    for (const l of this.listeners) l();
  }

  /** De stappen, oudste eerst (alleen lezen). */
  list(): readonly UndoStep[] {
    return this.steps;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Een stap op de stapel (of in de lopende `batch`, of in `target`). Geeft het id, voor de knop in een melding. */
  push(step: NewUndoStep, target?: UndoTarget): string | null {
    if (target === false) return null;
    const at = this.now();
    const full: UndoStep = { ...step, id: newStepId(), at };
    const bucket = target ?? this.collecting;
    if (bucket) {
      bucket.push(full);
      return full.id;
    }
    this.steps = pushStep(this.steps, full, at, this.opts.limit ?? APP_UNDO_LIMIT);
    this.changed();
    // Samengevoegd met de vorige (typen in dezelfde naam): dan houdt de stap het id van de vorige.
    return this.steps.at(-1)?.id ?? null;
  }

  /**
   * Alles wat `fn` (synchroon) op de stapel zet, is samen één stap (`label`: wat er na terugdraaien in de melding
   * staat). Eén stap erin: die stap zelf (zonder label met zijn eigen beschrijving). Met `keepOpen` komt er ook een stap
   * als er nog niets in zit: wat later nog bij hoort, zet je in `bucket` (geef het mee als `target`).
   */
  batch<T>(label: string | null, fn: () => T, opts: { keepOpen?: boolean; scope?: string } = {}): { result: T; stepId: string | null; bucket: UndoStep[] } {
    if (this.collecting) return { result: fn(), stepId: null, bucket: this.collecting };
    const bucket: UndoStep[] = [];
    this.collecting = bucket;
    let result: T;
    try {
      result = fn();
    } finally {
      this.collecting = null;
    }
    if (!bucket.length && !opts.keepOpen) return { result, stepId: null, bucket };
    const step: NewUndoStep =
      bucket.length === 1 && !opts.keepOpen
        ? { ...bucket[0]!, label: label ?? bucket[0]!.label, mergeKey: label ? undefined : bucket[0]!.mergeKey }
        : { ...combineSteps("", label ?? t("ongedaanBord.wijziging"), bucket), ...(opts.scope ? { scope: opts.scope } : {}) };
    return { result, stepId: this.push(step), bucket };
  }

  /** Haal een stap van de stapel zonder hem terug te draaien (de actie zelf lukte niet). */
  drop(id: string) {
    const before = this.steps.length;
    this.steps = this.steps.filter((s) => s.id !== id);
    if (this.steps.length !== before) this.changed();
  }

  /** Een celwijziging werd niet opgeslagen en sprong terug naar `back`: niets om terug te draaien (`forgetChange`). */
  forget(rowId: string, property: string, failed: PropValue, back: PropValue) {
    forgetChange(this.steps, rowId, property, failed, back);
    this.changed();
  }

  /** Alles weg (tests, uitloggen). */
  clear() {
    this.steps = [];
    this.changed();
  }

  /** Een scherm meldt zich aan zolang het open is. Geeft de functie om zich weer af te melden. */
  registerScope(scope: string, handlers: UndoScopeHandlers = {}): () => void {
    let set = this.scopes.get(scope);
    if (!set) this.scopes.set(scope, (set = new Set()));
    set.add(handlers);
    return () => {
      const s = this.scopes.get(scope);
      s?.delete(handlers);
      if (s && !s.size) this.scopes.delete(scope);
    };
  }

  /** Is het scherm van deze scope open? */
  isAlive(scope: string) {
    return Boolean(this.scopes.get(scope)?.size);
  }

  private handlersOf(scope: string | undefined): UndoScopeHandlers[] {
    return scope ? [...(this.scopes.get(scope) ?? [])] : [];
  }

  /**
   * Een stap terugdraaien: zonder `id` de laatste (Ctrl+Z), met `id` precies die stap (de knop in een melding).
   * Geeft terug hoe het afliep, met de tekst voor de melding.
   */
  async undo(id?: string): Promise<UndoResult> {
    const { step, rest, expired } = takeNext(this.steps, { id, alive: (s) => this.isAlive(s) });
    const changed = rest.length !== this.steps.length;
    this.steps = rest;
    if (changed) this.changed();
    if (expired) return { status: "expired", text: t("ongedaan.verlopen"), stepId: expired.id };
    if (!step) return id !== undefined ? { status: "missing", text: t("ongedaan.alTerug"), stepId: id } : { status: "none", text: t("ongedaan.niets"), stepId: null };
    const handlers = this.handlersOf(step.scope);
    // De nieuwste aanmelding van het scherm: die hoort bij wat er nu op het scherm staat.
    const live = handlers.at(-1)?.live;
    try {
      const out: UndoOutcome | void = await step.run(step, live);
      if (out?.reload) await Promise.all(this.handlersOf(step.scope).map((h) => h.reload?.()));
      if (out?.skipped) {
        const conflict = out.conflicts?.[0];
        return out.restored
          ? { status: "partial", text: t("ongedaanBord.deels", { stap: step.label }), stepId: step.id, label: step.label, conflict }
          : { status: "conflict", text: t("ongedaanBord.conflict"), stepId: step.id, label: step.label, conflict };
      }
      return { status: "done", text: step.label, stepId: step.id };
    } catch {
      // Terug op de stapel, zodat "Opnieuw" (of nog eens Ctrl+Z) het nog eens probeert.
      this.steps = [...this.steps, step];
      this.changed();
      await Promise.all(this.handlersOf(step.scope).map((h) => h.onError?.())).catch(() => undefined);
      return { status: "error", text: t("ongedaan.mislukt"), stepId: step.id };
    }
  }
}

let stack: UndoStack | null = null;
/** De stapel van dit tabblad. */
export function undoStack(): UndoStack {
  return (stack ??= new UndoStack());
}

// --- Toetsen ---------------------------------------------------------------------------------

type KeyLike = { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; key: string };

/** Cmd+Z of Ctrl+Z (zonder Shift: dat is opnieuw doen). */
export const isUndoKey = (e: KeyLike) => (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z";
/** Cmd+Shift+Z, Ctrl+Shift+Z of Ctrl+Y. */
export const isRedoKey = (e: KeyLike) => (e.metaKey || e.ctrlKey) && !e.altKey && ((e.shiftKey && e.key.toLowerCase() === "z") || (!e.shiftKey && e.key.toLowerCase() === "y"));

/** Invoervelden waarin Ctrl+Z tekst terugzet (geen vinkjes, knoppen of schuifjes). */
const TEXT_INPUTS = new Set(["", "text", "search", "email", "url", "tel", "password", "number", "date", "datetime-local", "time", "month", "week"]);

/**
 * Staat de focus in een tekstveld (input, textarea, contenteditable)? Dan is Ctrl+Z voor de tekst, niet voor de laag.
 * Een bord midden op een pagina staat in een blok met `contenteditable="false"`: dat telt niet als tekstveld.
 */
export function isTextField(target: unknown): boolean {
  const el = target as { closest?: (s: string) => Element | null; tagName?: string } | null;
  if (!el?.closest) return false;
  const field = el.closest("input, textarea");
  if (field) return field.tagName === "TEXTAREA" || TEXT_INPUTS.has((field.getAttribute("type") ?? "").toLowerCase());
  const editable = el.closest("[contenteditable]");
  return Boolean(editable && editable.getAttribute("contenteditable") !== "false");
}
