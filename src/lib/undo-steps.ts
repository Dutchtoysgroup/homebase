import { t } from "./teksten";
import type { NewUndoStep, UndoOutcome } from "./undo-stack";

/**
 * Stappen voor de ongedaan-maken-laag (F3, batch 3 ronde 2; besluit 47) op plekken die eerst een `confirm()` hadden of
 * geen terugweg: pagina's naar de prullenbak en terug, verplaatsen en dupliceren, het archief, een versie terugzetten,
 * tijd weghalen en een fotobundeling opheffen. Puur: de serveracties komen als `deps` binnen, zodat de stappen zonder
 * browser te testen zijn (tests/ongedaan-maken-plekken.test.ts). Het scherm zet de stap op de stapel met `offerUndo`.
 *
 * Regels (zie src/lib/undo-stack.ts): één handeling is één stap; lukt terugdraaien niet, dan gooit `run` een fout en
 * blijft de stap staan ("Terugdraaien is niet gelukt · Opnieuw"); wat intussen door iemand anders veranderd is, blijft
 * staan en telt als `skipped` (de conflictregel).
 */

/** Antwoord van een serveractie in de vorm van `menuAction`/`commentAction`. */
export type ActionResult = { ok: true } | { ok: false; error: string };
type Deps = { after?: () => unknown };

/** Een serveractie die { ok: false } geeft, is voor de laag een fout: de stap blijft staan. */
export async function must<T extends ActionResult>(p: Promise<T>): Promise<Extract<T, { ok: true }>> {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
  return r as Extract<T, { ok: true }>;
}

const name = (title: string | null | undefined) => title || t("item.naamloos");
const one: UndoOutcome = { restored: 1, skipped: 0 };

// --- Pagina's ---------------------------------------------------------------------------------------------------

/** Ongedaan maken na "naar de prullenbak": de pagina (met wat er in dezelfde keer mee ging) komt terug. */
export function pageTrashStep(page: { id: string; title: string }, deps: Deps & { restore: (id: string) => Promise<ActionResult> }): NewUndoStep {
  return {
    label: t("ongedaan2.pagina.uitPrullenbak", { titel: name(page.title) }),
    scope: "paginas",
    run: async () => {
      await must(deps.restore(page.id));
      await deps.after?.();
      return one;
    },
  };
}

/** Ongedaan maken na "terugzetten" uit de prullenbak: weer naar de prullenbak. */
export function pageRestoreStep(page: { id: string; title: string }, deps: Deps & { trash: (id: string) => Promise<ActionResult> }): NewUndoStep {
  return {
    label: t("ongedaan2.pagina.weerInPrullenbak", { titel: name(page.title) }),
    scope: "paginas",
    run: async () => {
      await must(deps.trash(page.id));
      await deps.after?.();
      return one;
    },
  };
}

/** Is `target` een geldige plek ("page:<id>" of "space:<id>")? */
export const isPlace = (target: unknown): target is string => typeof target === "string" && /^(page|space):[0-9a-f-]{36}$/i.test(target);

/**
 * Ongedaan maken na verplaatsen: terug naar de oude plek (`from`, zoals movePageAction hem teruggeeft). De pagina komt
 * onderaan die plek: de volgorde tussen de pagina's daar bewaart de server niet.
 */
export function pageMoveStep(page: { id: string; title: string }, from: string, deps: Deps & { move: (id: string, target: string) => Promise<ActionResult> }): NewUndoStep {
  return {
    label: t("ongedaan2.pagina.terugVerplaatst", { titel: name(page.title) }),
    scope: "paginas",
    run: async () => {
      await must(deps.move(page.id, from));
      await deps.after?.();
      return one;
    },
  };
}

/** Ongedaan maken na dupliceren: de kopie gaat naar de prullenbak (en is daar nog 30 dagen terug te zetten). */
export function pageDuplicateStep(copy: { id: string; title: string }, deps: Deps & { trash: (id: string) => Promise<ActionResult> }): NewUndoStep {
  return {
    label: t("ongedaan2.pagina.kopieWeg", { titel: name(copy.title) }),
    scope: "paginas",
    run: async () => {
      await must(deps.trash(copy.id));
      await deps.after?.();
      return one;
    },
  };
}

// --- Paginageschiedenis -------------------------------------------------------------------------------------------

/**
 * Ongedaan maken na "deze versie terugzetten". Terugzetten bewaart eerst de stand van daarvoor als versie
 * (src/lib/versions.ts); die zetten we terug. Conflictregel: is de pagina sinds het terugzetten weer gewijzigd
 * (`updatedAt` anders dan direct erna), dan niets terugzetten: de stand van daarvoor staat nog in de geschiedenis.
 */
export function versionRestoreStep(
  input: { savedVersionId: string; updatedAt: string },
  deps: Deps & {
    current: () => Promise<{ ok: true; current: { updatedAt: string } } | { ok: false; error: string }>;
    restore: (versionId: string) => Promise<ActionResult>;
  },
): NewUndoStep {
  return {
    label: t("ongedaan2.versie.terug"),
    scope: "paginas",
    run: async () => {
      const now = await must(deps.current());
      if (now.current.updatedAt !== input.updatedAt) return { restored: 0, skipped: 1 };
      await must(deps.restore(input.savedVersionId));
      await deps.after?.();
      return one;
    },
  };
}

// --- Uren --------------------------------------------------------------------------------------------------------

/** Wat er nodig is om weggehaalde tijd terug te zetten. Een timer die nog loopt, kan dat niet (`null`). */
export function timeEntryBack(entry: { endedAt: string | null; seconds: number; day: string; note: string | null }): { minutes: number; day: string; note: string } | null {
  if (!entry.endedAt) return null;
  return { minutes: Math.min(24 * 60, Math.max(1, Math.round(entry.seconds / 60))), day: entry.day, note: entry.note ?? "" };
}

/**
 * Ongedaan maken na "deze tijd weghalen": dezelfde minuten op dezelfde dag, met dezelfde notitie, op hetzelfde item
 * (via logTime, dus met dezelfde rechtencontrole). Het overzicht en de CSV tonen precies wat er stond.
 */
export function timeEntryStep(
  entry: { pageId: string; endedAt: string | null; seconds: number; day: string; note: string | null },
  deps: Deps & { log: (rowId: string, minutes: number, day: string, note?: string) => Promise<ActionResult> },
): NewUndoStep | null {
  const back = timeEntryBack(entry);
  if (!back) return null;
  return {
    label: t("ongedaan2.tijd.terug"),
    scope: "uren",
    run: async () => {
      await must(deps.log(entry.pageId, back.minutes, back.day, back.note));
      await deps.after?.();
      return one;
    },
  };
}

// --- Fotobundeling -----------------------------------------------------------------------------------------------

/** Ongedaan maken na "bundeling opheffen": dezelfde aanvragen weer samen, onder dezelfde naam. */
export function shotCancelStep(
  boardId: string,
  shot: { title: string; requests: { id: string }[] },
  deps: Deps & { create: (input: { boardId: string; rowIds: string[]; title: string }) => Promise<unknown> },
): NewUndoStep {
  return {
    label: t("ongedaan2.foto.terug", { titel: shot.title }),
    scope: `db:${boardId}`,
    run: async () => {
      await deps.create({ boardId, rowIds: shot.requests.map((r) => r.id), title: shot.title });
      await deps.after?.();
      return one;
    },
  };
}

// --- Zonder prullenbak ------------------------------------------------------------------------------------------

/**
 * Ongedaan maken na verwijderen van iets zonder prullenbak (update, automatisering, sjabloon, focusrecord, lopende
 * timer): de server zet terug wat er op de herstelbon staat. Zonder bon is er geen stap.
 */
export function herstelStep(bon: string | null | undefined, label: string, scope: string, deps: Deps & { herstel: (bon: string) => Promise<ActionResult> }): NewUndoStep | null {
  if (!bon) return null;
  return {
    label,
    scope,
    run: async () => {
      await must(deps.herstel(bon));
      await deps.after?.();
      return one;
    },
  };
}

// --- Archief -----------------------------------------------------------------------------------------------------

export type ArchivedThing = { kind: "item" | "group" | "board"; id: string; boardId: string; title: string };

/**
 * Ongedaan maken na terugzetten uit het archief (één of meer regels): weer archiveren. Datum en "door" worden die van
 * nu: het archief kent geen "terug in de oude staat".
 */
export function archiveRestoreStep(
  entries: ArchivedThing[],
  deps: Deps & {
    archiveItem: (rowId: string) => Promise<unknown>;
    archiveGroup: (boardId: string, groupId: string) => Promise<ActionResult>;
    archiveBoard: (boardId: string) => Promise<ActionResult>;
  },
): NewUndoStep {
  return {
    label: entries.length === 1 ? t("ongedaan2.archief.weer", { item: name(entries[0]!.title) }) : t("ongedaan2.archief.meerWeer", { n: entries.length }),
    scope: "archief",
    run: async () => {
      let restored = 0;
      let failed: unknown = null;
      // Na elkaar: groepen en borden veranderen het schema, gelijktijdig zou dat botsen.
      for (const e of entries) {
        try {
          if (e.kind === "item") await deps.archiveItem(e.id);
          else if (e.kind === "group") await must(deps.archiveGroup(e.boardId, e.id));
          else await must(deps.archiveBoard(e.id));
          restored++;
        } catch (err) {
          failed ??= err;
        }
      }
      if (!restored && failed) throw failed;
      await deps.after?.();
      return { restored, skipped: entries.length - restored };
    },
  };
}

/** Ongedaan maken na "naar de prullenbak" vanuit het archief: het item komt terug, nog steeds gearchiveerd. */
export function archiveTrashStep(entry: ArchivedThing, deps: Deps & { restoreRow: (rowId: string) => Promise<unknown> }): NewUndoStep {
  return {
    label: t("ongedaan2.archief.weer", { item: name(entry.title) }),
    scope: "archief",
    run: async () => {
      await deps.restoreRow(entry.id);
      await deps.after?.();
      return one;
    },
  };
}
