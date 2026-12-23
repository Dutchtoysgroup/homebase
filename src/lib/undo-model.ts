import type { PropValue } from "./db-model";
import type { LaterChange } from "./undo-conflict";

/**
 * Ongedaan maken, de pure kant (BO-2, BO-3, BO-4; docs/ux-visie.md 3.1, F3): stappen erop zetten, er één afhalen,
 * stappen samenvoegen en bepalen welke celwaarden terug mogen. De stapel zelf (één per tabblad, voor de hele app) staat
 * in `src/lib/undo-stack.ts`; dit bestand weet niets van React, meldingen of toetsen.
 *
 * Elke wijziging die je doet is één stap: een celwaarde, toevoegen, verwijderen, verplaatsen, archiveren, plakken of een
 * bulkactie, een to-do afvinken of een melding gelezen maken. Wat bij elkaar hoort (een item met zijn subitems, plakken
 * van meer cellen, bulk) is samen één stap. Ctrl+Z pakt altijd de bovenste stap; de knop in een melding precies de
 * stap van die melding.
 */

/** Een veld dat bleef staan omdat het intussen weer gewijzigd was. `left`: wat jij erin had gezet. */
export interface UndoConflict {
  rowId: string;
  /** Kolom-id, of "title" voor de naam. */
  property: string;
  left: PropValue;
  /** Wie het wijzigde, als dat al bekend is (anders vraagt de laag het aan de server). */
  who?: LaterChange;
}

/** Wat terugdraaien opleverde. `skipped`: waarden die intussen weer gewijzigd waren en dus bleven staan. */
export interface UndoOutcome {
  restored: number;
  skipped: number;
  /** Welke velden bleven staan, voor "Kim wijzigde dit om 14:10; niet teruggezet · Bekijk". */
  conflicts?: UndoConflict[];
  /** Daarna het bord opnieuw laden (bij een samengestelde stap één keer, aan het eind). */
  reload?: boolean;
}

/** Eén celwijziging: wat er stond en wat jij erin zette. Alleen de velden die echt veranderden. */
export interface CellChange {
  rowId: string;
  before: CellValues;
  after: CellValues;
}
export interface CellValues {
  title?: string;
  props: Record<string, PropValue>;
}

export interface UndoStep {
  id: string;
  /** Wat er na terugdraaien in de melding staat ("Status teruggezet"). */
  label: string;
  /**
   * Draait de stap terug. Krijgt de stap zelf mee (bij samengevoegde celstappen staan de waarden in `cells`) en wat
   * het scherm van de stap nu aanbiedt (`live`, zie `scope`): leeg als dat scherm niet open is.
   */
  run: (step: UndoStep, live?: unknown) => Promise<UndoOutcome | void>;
  /**
   * Waar de stap bij hoort, bijvoorbeeld `db:<id>` (een bord of tabel), `mijn-werk` of `inbox`. Na terugdraaien laadt
   * dat scherm opnieuw als de stap daarom vraagt (`reload`), en het scherm geeft `live` mee aan `run`.
   */
  scope?: string;
  /** Alleen terug te draaien als het scherm van `scope` open is (een celwaarde: vergelijken met wat er nu staat). */
  needsScope?: boolean;
  /** Bij een samengestelde stap (`combineSteps`): de stappen erin. Die lijst mag nog groeien. */
  parts?: UndoStep[];
  /** Celwijzigingen van deze stap (voor samenvoegen en de conflictregel). */
  cells?: CellChange[];
  /** Twee stappen met dezelfde sleutel kort na elkaar worden één stap (typen in een naam). */
  mergeKey?: string;
  /** Wanneer de stap erop kwam (ms). */
  at?: number;
  /** Een stap zonder inhoud (een toevoeging die niet lukte, een lege bulkactie) slaat Ctrl+Z over. */
  isEmpty?: () => boolean;
}

/** Zoveel stappen per bord (de standaard van `pushStep`). */
export const UNDO_LIMIT = 20;
/** Zoveel stappen in de stapel van de hele app (één per tabblad). */
export const APP_UNDO_LIMIT = 50;
/** Binnen deze tijd worden wijzigingen aan hetzelfde veld één stap. */
export const MERGE_MS = 2000;

/** Zet een stap bovenop. Dezelfde `mergeKey` als de bovenste, kort erna: samen één stap, met het oudste "ervoor". */
export function pushStep(stack: readonly UndoStep[], step: UndoStep, now = Date.now(), limit = UNDO_LIMIT): UndoStep[] {
  const top = stack.at(-1);
  if (top && step.mergeKey && top.mergeKey === step.mergeKey && top.at !== undefined && now - top.at < MERGE_MS && top.cells && step.cells) {
    return [...stack.slice(0, -1), { ...step, id: top.id, at: now, cells: mergeCells(top.cells, step.cells) }];
  }
  return [...stack, { ...step, at: now }].slice(-limit);
}

/**
 * Haalt een stap van de stapel: met `id` precies die (de knop in een melding), anders de bovenste die iets bevat
 * (Ctrl+Z). Lege stappen bovenop verdwijnen meteen.
 */
export function takeStep(stack: readonly UndoStep[], id?: string): { step: UndoStep | null; rest: UndoStep[] } {
  if (id !== undefined) {
    const i = stack.findIndex((s) => s.id === id);
    if (i < 0) return { step: null, rest: [...stack] };
    return { step: stack[i]!, rest: [...stack.slice(0, i), ...stack.slice(i + 1)] };
  }
  const rest = [...stack];
  while (rest.length) {
    const step = rest.pop()!;
    if (!stepIsEmpty(step)) return { step, rest };
  }
  return { step: null, rest };
}

/**
 * De volgende stap voor Ctrl+Z of de knop in een melding, met oog voor schermen die niet meer open zijn. `alive` zegt
 * of het scherm van een scope open is. Een stap met `needsScope` waarvan het scherm dicht is, is verlopen: hij gaat van
 * de stapel en komt terug in `expired` (de laag meldt dat kort), en Ctrl+Z draait dan bij deze keer niets anders terug.
 * Lege stappen bovenop vallen stil weg, zoals bij `takeStep`.
 */
export function takeNext(
  stack: readonly UndoStep[],
  opts: { id?: string; alive?: (scope: string) => boolean } = {},
): { step: UndoStep | null; rest: UndoStep[]; expired: UndoStep | null } {
  const { step, rest } = takeStep(stack, opts.id);
  if (!step) return { step: null, rest, expired: null };
  const gone = needsScope(step) && step.scope !== undefined && !(opts.alive?.(step.scope) ?? false);
  return gone ? { step: null, rest, expired: step } : { step, rest, expired: null };
}

/** Zit er niets (meer) in deze stap: een toevoeging die niet lukte, of celwijzigingen die niet werden opgeslagen? */
export const stepIsEmpty = (step: UndoStep): boolean => Boolean(step.isEmpty?.() || (step.cells && !step.cells.length));

/** Heeft de stap (of een stap erin) het scherm van zijn scope nodig? */
export const needsScope = (step: UndoStep): boolean => Boolean(step.needsScope || step.parts?.some((p) => !stepIsEmpty(p) && needsScope(p)));

/**
 * Een wijziging werd niet opgeslagen en sprong terug naar `back`: haal hem uit de stappen, zodat Ctrl+Z niet iets
 * probeert terug te draaien wat er nooit was. Was hij samengevoegd met een eerdere wijziging die wel lukte (snel achter
 * elkaar hetzelfde veld), dan blijft die staan. Past de stappen zelf aan (`cells`), ook binnen een samengestelde stap.
 */
export function forgetChange(steps: readonly UndoStep[], rowId: string, property: string, failed: PropValue, back: PropValue) {
  for (const step of steps) {
    if (step.parts) forgetChange(step.parts, rowId, property, failed, back);
    if (!step.cells) continue;
    for (const c of step.cells) {
      if (c.rowId !== rowId) continue;
      if (property === "title") {
        if (c.after.title === undefined || !sameValue(c.after.title, failed)) continue;
        if (sameValue(c.before.title, back)) {
          delete c.after.title;
          delete c.before.title;
        } else c.after.title = String(back ?? "");
      } else if (property in c.after.props && sameValue(c.after.props[property], failed)) {
        if (sameValue(c.before.props[property], back)) {
          delete c.after.props[property];
          delete c.before.props[property];
        } else c.after.props[property] = back;
      }
    }
    for (let i = step.cells.length - 1; i >= 0; i--) {
      const { after } = step.cells[i]!;
      if (after.title === undefined && !Object.keys(after.props).length) step.cells.splice(i, 1);
    }
  }
}

/**
 * Meer stappen als één (een item met subitems, plakken, bulk). `steps` mag nog groeien nadat de stap op de stapel
 * staat (items die na het plakken nog bij de server worden gemaakt). Terugdraaien gaat in omgekeerde volgorde; laden
 * gebeurt één keer, aan het eind.
 */
export function combineSteps(id: string, label: string, steps: UndoStep[]): UndoStep {
  return {
    id,
    label,
    scope: steps.find((s) => s.scope !== undefined)?.scope,
    parts: steps,
    isEmpty: () => steps.every(stepIsEmpty),
    run: async (_self, live) => {
      const total: UndoOutcome = { restored: 0, skipped: 0 };
      for (const s of [...steps].reverse()) {
        if (stepIsEmpty(s)) continue;
        const out = await s.run(s, live);
        if (!out) {
          total.restored++;
          continue;
        }
        total.restored += out.restored;
        total.skipped += out.skipped;
        if (out.conflicts?.length) (total.conflicts ??= []).push(...out.conflicts);
        if (out.reload) total.reload = true;
      }
      return total;
    },
  };
}

/** Twee reeksen celwijzigingen als één: per rij en veld het oudste "ervoor" en het nieuwste "erna". */
export function mergeCells(older: CellChange[], newer: CellChange[]): CellChange[] {
  const out = older.map((c) => ({ rowId: c.rowId, before: { ...c.before, props: { ...c.before.props } }, after: { ...c.after, props: { ...c.after.props } } }));
  for (const n of newer) {
    const o = out.find((c) => c.rowId === n.rowId);
    if (!o) {
      out.push(n);
      continue;
    }
    if (n.after.title !== undefined) {
      if (o.before.title === undefined) o.before.title = n.before.title;
      o.after.title = n.after.title;
    }
    for (const [k, v] of Object.entries(n.after.props)) {
      if (!(k in o.before.props)) o.before.props[k] = n.before.props[k] ?? null;
      o.after.props[k] = v;
    }
  }
  return out;
}

/** Leeg is leeg: null, "", [] en een uitgevinkt vakje tellen als hetzelfde. */
const isBlank = (v: unknown) => v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && v.length === 0);

/** Vaste volgorde van sleutels, zodat `{start, end}` en `{end, start}` gelijk zijn. */
function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]));
  return v;
}

/** Zijn twee celwaarden hetzelfde? */
export function sameValue(a: unknown, b: unknown): boolean {
  if (isBlank(a) && isBlank(b)) return true;
  if (isBlank(a) || isBlank(b)) return false;
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

/** Wat er veranderde tussen `before` en `after` (alleen de velden die echt anders zijn). Null als er niets veranderde. */
export function diffCells(rowId: string, current: { title: string; props: Record<string, PropValue> }, after: CellValues): CellChange | null {
  const change: CellChange = { rowId, before: { props: {} }, after: { props: {} } };
  let any = false;
  if (after.title !== undefined && !sameValue(current.title, after.title)) {
    change.before.title = current.title;
    change.after.title = after.title;
    any = true;
  }
  for (const [k, v] of Object.entries(after.props)) {
    const was = current.props[k] ?? null;
    if (sameValue(was, v)) continue;
    change.before.props[k] = was;
    change.after.props[k] = v;
    any = true;
  }
  return any ? change : null;
}

/**
 * De conflictregel: een veld gaat alleen terug als het nog is wat jij achterliet. Wat intussen (door een collega, een
 * automatisering of jezelf) weer veranderde, blijft staan en telt als overgeslagen. Is de rij er niet meer, dan gaat
 * er niets terug.
 */
export function revertPatch(
  current: { title: string; props: Record<string, PropValue> } | undefined,
  change: CellChange,
): { patch: CellValues | null; restored: number; skipped: number; conflicts: UndoConflict[] } {
  const fields = (change.after.title !== undefined ? 1 : 0) + Object.keys(change.after.props).length;
  if (!current) return { patch: null, restored: 0, skipped: fields, conflicts: [] };
  const patch: CellValues = { props: {} };
  const conflicts: UndoConflict[] = [];
  let restored = 0;
  /** Stond al terug (bijvoorbeeld bij Opnieuw nadat een deel wel lukte): niets te doen, en ook geen conflict. */
  let already = 0;
  if (change.after.title !== undefined) {
    if (sameValue(current.title, change.after.title)) {
      patch.title = change.before.title ?? "";
      restored++;
    } else if (sameValue(current.title, change.before.title)) already++;
    else conflicts.push({ rowId: change.rowId, property: "title", left: change.after.title });
  }
  for (const [k, v] of Object.entries(change.after.props)) {
    if (!sameValue(current.props[k] ?? null, v)) {
      if (sameValue(current.props[k] ?? null, change.before.props[k] ?? null)) already++;
      else conflicts.push({ rowId: change.rowId, property: k, left: v });
      continue;
    }
    patch.props[k] = change.before.props[k] ?? null;
    restored++;
  }
  return { patch: restored ? patch : null, restored: restored + already, skipped: conflicts.length, conflicts };
}

/** Waar een verplaatst item terug moet: voor het item dat er eerst na kwam (null: achteraan). */
export function previousNeighbour(order: readonly { id: string }[], rowId: string): string | null | undefined {
  const i = order.findIndex((r) => r.id === rowId);
  if (i < 0) return undefined;
  return order[i + 1]?.id ?? null;
}
