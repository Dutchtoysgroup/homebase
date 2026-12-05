import { AsyncLocalStorage } from "node:async_hooks";

/**
 * R32: wat via de API of de MCP gebeurt, loopt binnen deze scope (zie runTool in src/lib/api/tools.ts). Zo weten de
 * rechtencontroles dat een ruimte of bord met "niet beschikbaar via API/MCP" dicht moet blijven, ook voor wie er in
 * de browser gewoon bij mag.
 */
const scope = new AsyncLocalStorage<true>();

export const viaApi = () => scope.getStore() === true;
export const runViaApi = <T>(fn: () => Promise<T>): Promise<T> => scope.run(true, fn);

export const API_BLOCKED_MESSAGE = "Dit staat in een ruimte of bord dat niet beschikbaar is via de API en de MCP. Open het in Homebase zelf.";

/** Velden die naar een pagina, item, bord of ruimte wijzen. */
const REF_KEYS = ["id", "pageId", "rowId", "databaseId", "boardId", "spaceId", "parentId", "targetId"] as const;

/**
 * Haalt uit een antwoord van een tool alles weg wat bij een afgeschermde ruimte of een afgeschermd bord hoort: een
 * element van een lijst met een verwijzing naar een afgeschermd id valt weg. Een vangnet naast de rechtencontrole: zo
 * lekken ook overzichten (zoeken, Mijn werk, meldingen) geen titels.
 */
export function stripBlocked<T>(value: T, blocked: ReadonlySet<string>): T {
  if (!blocked.size) return value;
  const hits = (v: unknown) =>
    Boolean(v) && typeof v === "object" && !Array.isArray(v) && REF_KEYS.some((k) => {
      const ref = (v as Record<string, unknown>)[k];
      return typeof ref === "string" && blocked.has(ref);
    });
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.filter((x) => !hits(x)).map(walk);
    if (v && typeof v === "object" && !(v instanceof Date)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}
