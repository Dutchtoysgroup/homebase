import { valueText } from "./value-text";
import type { DbSchema, PropValue, Props } from "./db-model";
import { t } from "./teksten";

/**
 * Activiteitenlog (4.6), het pure deel: welke velden er echt veranderden, en hoe je dat in een zin zegt. De server
 * (src/lib/activity.ts) schrijft en leest de regels.
 */

export type ActivityKind = "created" | "updated" | "deleted" | "restored";

export interface ActivityChange {
  /** Kolom-id, of "title" voor de naam. */
  property: string;
  before: PropValue | null;
  after: PropValue | null;
}

/** Snel na elkaar hetzelfde veld aanpassen (typen, of eerst de verkeerde keuze) wordt één regel. */
export const COALESCE_MS = 2 * 60_000;

/** Leeg is leeg: null, "", [] en een datum zonder begin tellen hetzelfde. */
function norm(v: PropValue | null | undefined): PropValue | null {
  if (v === undefined || v === null || v === "") return null;
  if (Array.isArray(v) && v.length === 0) return null;
  if (typeof v === "object" && !Array.isArray(v) && "start" in (v as object) && !(v as { start?: string }).start) return null;
  return v;
}

export function sameValue(a: PropValue | null | undefined, b: PropValue | null | undefined): boolean {
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/** Wat een wijziging echt veranderde, veld voor veld. Berekende kolommen tellen niet mee. */
export function changesOf(schema: DbSchema, before: { title: string; props: Props }, patch: { title?: string; props?: Props }): ActivityChange[] {
  const out: ActivityChange[] = [];
  if (patch.title !== undefined && patch.title !== before.title) out.push({ property: "title", before: before.title || null, after: patch.title || null });
  for (const [id, value] of Object.entries(patch.props ?? {})) {
    const p = schema.properties.find((x) => x.id === id);
    if (!p || p.type === "formula" || p.type === "rollup" || p.type === "id" || p.type === "createdTime" || p.type === "lastEditedTime" || p.type === "createdBy" || p.type === "lastEditedBy" || p.type === "completedTime") continue;
    if (!sameValue(before.props[id], value)) out.push({ property: id, before: norm(before.props[id]), after: norm(value) });
  }
  return out;
}

const short = (s: string) => (s.length > 80 ? `${s.slice(0, 77)}…` : s);

/** Een waarde als korte tekst. Relaties tellen we (de titels kunnen geheim zijn), tijd telt in minuten. */
export function activityValue(schema: DbSchema, property: string, value: PropValue | null | undefined, people: Record<string, string>): string {
  const v = norm(value);
  if (v === null) return "";
  if (property === "title") return short(String(v));
  const p = schema.properties.find((x) => x.id === property);
  if (!p) return short(Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v));
  if (p.type === "relation") return t("activiteit.gekoppeld", { n: Array.isArray(v) ? v.length : 1 });
  if (p.type === "timeTracking") return "";
  return short(valueText(p, v, people));
}

export function fieldName(schema: DbSchema, property: string | null): string {
  if (!property) return "";
  if (property === "title") return t("activiteit.naam");
  return schema.properties.find((p) => p.id === property)?.name ?? t("activiteit.wegKolom");
}

/** De zin in het log: "Nikita wijzigde Status van Bezig naar Klaar". */
export function activitySentence(e: { kind: ActivityKind; actorName: string; field: string; from: string; to: string; via?: string | null }): string {
  const wie = e.actorName;
  let s: string;
  if (e.kind === "created") s = t("activiteit.gemaakt", { wie });
  else if (e.kind === "deleted") s = t("activiteit.verwijderd", { wie });
  else if (e.kind === "restored") s = t("activiteit.teruggezet", { wie });
  else if (e.from && e.to) s = t("activiteit.gewijzigd", { wie, veld: e.field, van: e.from, naar: e.to });
  else if (e.to) s = t("activiteit.ingevuld", { wie, veld: e.field, naar: e.to });
  else s = t("activiteit.geleegd", { wie, veld: e.field, van: e.from });
  if (e.via) s += e.via === "terugzetten" ? ` ${t("activiteit.viaTerug")}` : ` ${t("activiteit.via", { via: e.via })}`;
  return s;
}

/**
 * Besluit 13: een nieuw batch-id voor een bulkactie in de browser, zodat de server alle regels ervan hetzelfde
 * kenmerk geeft. Null als de browser geen `crypto.randomUUID` heeft (dan gewoon losse regels).
 */
export function newBatchId(): string | null {
  return typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() : null;
}

/** Zo kort na elkaar horen losse wijzigingen van dezelfde persoon bij elkaar in de Geschiedenis van een bord. */
export const SAMEN_MS = 2 * 60_000;

/** Eén regel of groep in de Geschiedenis van een bord. */
export interface ActivityGroup<T> {
  /** Een bulkactie: in één keer terug met dit kenmerk. */
  batchId: string | null;
  /** Losse wijzigingen kort na elkaar: samen terug met deze id's (per stuk met de conflictregel). */
  ids: string[] | null;
  entries: T[];
}

/**
 * De Geschiedenis van een bord (nieuwste eerst): bulkacties samen (`groupByBatch`), en losse wijzigingen van dezelfde
 * persoon binnen twee minuten na elkaar ook. Alleen wat je per stuk mag terugzetten. Deed iemand anders er iets
 * tussen, dan begint een nieuwe groep; wat een automatisering erbij deed, staat er los onder.
 */
export function groupActivity<T extends { id: string; batchId: string | null; kind: string; via: string | null; actorId: string | null; at: string; canRevert: boolean }>(entries: readonly T[]): ActivityGroup<T>[] {
  const out: ActivityGroup<T>[] = [];
  let open: ActivityGroup<T> | null = null;
  for (const g of groupByBatch(entries)) {
    const e = g.entries[0]!;
    if (g.batchId) {
      open = null;
      out.push({ ...g, ids: null });
      continue;
    }
    const last: T | undefined = open?.entries.at(-1);
    const loose = e.kind === "updated" && e.canRevert && !e.via && Boolean(e.actorId);
    if (loose && open && last && last.actorId === e.actorId && Date.parse(last.at) - Date.parse(e.at) <= SAMEN_MS) {
      open.entries.push(e);
      continue;
    }
    const fresh: ActivityGroup<T> = { batchId: null, ids: null, entries: [e] };
    out.push(fresh);
    if (loose) open = fresh;
    else if (!(e.via && last && last.actorId === e.actorId)) open = null;
  }
  for (const g of out) if (!g.batchId && g.entries.length > 1) g.ids = g.entries.map((e) => e.id);
  return out;
}

/**
 * Regels van het log samen tonen: alle regels met hetzelfde batch-id (minstens twee) worden één groep, op de plek van
 * de nieuwste. Wat ertussen gebeurde (een automatisering die op de bulkactie reageerde, een collega) staat er los
 * onder. Verder blijft de volgorde zoals hij was (nieuwste eerst).
 */
export function groupByBatch<T extends { batchId: string | null }>(entries: readonly T[]): { batchId: string | null; entries: T[] }[] {
  const count = new Map<string, number>();
  for (const e of entries) if (e.batchId) count.set(e.batchId, (count.get(e.batchId) ?? 0) + 1);
  const groups = new Map<string, { batchId: string | null; entries: T[] }>();
  const out: { batchId: string | null; entries: T[] }[] = [];
  for (const e of entries) {
    if (!e.batchId || (count.get(e.batchId) ?? 0) < 2) {
      out.push({ batchId: null, entries: [e] });
      continue;
    }
    const g = groups.get(e.batchId);
    if (g) g.entries.push(e);
    else {
      const fresh = { batchId: e.batchId, entries: [e] };
      groups.set(e.batchId, fresh);
      out.push(fresh);
    }
  }
  return out;
}
