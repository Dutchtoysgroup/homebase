import { sortRows, type Row } from "./db-model";
import type { DatabaseChanges, DatabaseData } from "./databases";

/**
 * Herstelt de zelf-relatie (subitems) in het geheugen op basis van `data.rows`, zodat de server de rijen
 * niet dubbel over de lijn hoeft te sturen (`omitSelfRelated: true`).
 */
export function withSelfRelated(data: DatabaseData): DatabaseData {
  if (data.related[data.id]) return data;
  const hasSelf = data.schema.properties.some((p) => p.type === "relation" && p.relation?.databaseId === data.id);
  if (!hasSelf) return data;
  return {
    ...data,
    related: {
      ...data.related,
      [data.id]: { id: data.id, title: data.title, schema: data.schema, rows: data.rows, canCreate: data.canEdit },
    },
  };
}

/**
 * Wijzigingen van de server (R5) samenvoegen met wat het scherm al heeft. Zonder databasecode, dus ook in de browser.
 *
 * Geeft null terug als het niet veilig kan en het scherm beter alles opnieuw laadt: het schema veranderde, of het aantal
 * rijen klopt na het samenvoegen niet met wat de server telt (iets gemist, bijvoorbeeld na een lange onderbreking).
 */
export function applyChanges(data: DatabaseData, ch: DatabaseChanges): DatabaseData | null {
  if (ch.schemaChanged) return null;
  // Een stille poll verandert alleen de cursor. Behoud de verwijzingen voor de cellen en de berekende velden.
  if (!ch.rows.length && !ch.removed.length && !Object.keys(ch.commentCounts).length && !ch.time && !ch.previews) {
    if (ch.total !== data.rows.length) return null;
    const old = data.board?.archived ?? {};
    const counts = ch.archived;
    const same = !counts || (Object.keys(old).length === Object.keys(counts).length && Object.keys(counts).every((k) => old[k] === counts[k]));
    return {
      ...data,
      cursor: ch.cursor,
      board: same || !data.board ? data.board : { ...data.board, archived: counts },
    };
  }
  const drop = new Set(ch.removed);
  const changed = new Map(ch.rows.map((r) => [r.id, r]));
  const rows: Row[] = [];
  for (const r of data.rows) {
    if (drop.has(r.id)) continue;
    const next = changed.get(r.id);
    rows.push(next ?? r);
    changed.delete(r.id);
  }
  rows.push(...changed.values());
  if (rows.length !== ch.total) return null;
  const sorted = sortRows(rows);

  const ids = new Set([...ch.rows.map((r) => r.id), ...ch.removed]);
  const commentCounts = { ...data.commentCounts };
  for (const id of ids) {
    if (ch.commentCounts[id]) commentCounts[id] = ch.commentCounts[id];
    else delete commentCounts[id];
  }
  const merged: DatabaseData = { ...data, rows: sorted, commentCounts, cursor: ch.cursor };
  if (data.previews) {
    const previews = { ...data.previews, ...ch.previews };
    for (const id of ch.removed) delete previews[id];
    merged.previews = previews;
  }
  if (data.time) merged.time = { ...data.time, ...ch.time };
  if (data.board && ch.archived) merged.board = { ...data.board, archived: ch.archived };
  // Een relatie naar dezelfde database (subitems) gebruikt dezelfde rijen.
  const self = data.related[data.id];
  if (self) merged.related = { ...data.related, [data.id]: { ...self, rows: sorted } };
  return merged;
}

/** Rijen van een archiefgroep die je openklapt toevoegen (R5). */
export function addGroupRows(data: DatabaseData, groupId: string, extra: { rows: Row[]; commentCounts: Record<string, number>; time?: DatabaseData["time"] }): DatabaseData {
  const have = new Set(data.rows.map((r) => r.id));
  const rows = sortRows([...data.rows, ...extra.rows.filter((r) => !have.has(r.id))]);
  const archived = { ...data.board?.archived };
  delete archived[groupId];
  const self = data.related[data.id];
  return {
    ...data,
    rows,
    commentCounts: { ...data.commentCounts, ...extra.commentCounts },
    ...(data.time || extra.time ? { time: { ...data.time, ...extra.time } } : {}),
    ...(data.board ? { board: { ...data.board, archived } } : {}),
    ...(self ? { related: { ...data.related, [data.id]: { ...self, rows } } } : {}),
  };
}
