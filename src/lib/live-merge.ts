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
  if (data.rows.length !== ch.total && !ch.rows.length && !ch.removed.length) return null;
  const merged: DatabaseData = { ...data, cursor: ch.cursor };
  if (data.board && ch.archived) {
    const old = data.board.archived ?? {};
    const counts = ch.archived;
    if (Object.keys(old).length !== Object.keys(counts).length || Object.keys(counts).some(k => old[k] !== counts[k])) {
      merged.board = { ...data.board, archived: counts };
    }
  }
  if (!ch.rows.length && !ch.removed.length && !ch.time && !ch.previews) return merged;

  const drop = new Set(ch.removed);
  const changed = new Map(ch.rows.map(r => [r.id, r]));
  const rows: Row[] = [];
  let different = false;
  let reorder = false;
  for (const r of data.rows) {
    if (drop.has(r.id)) {
      different = true;
      continue;
    }
    const next = changed.get(r.id);
    // Door de overlap van vijf seconden kunnen we dezelfde rij meer dan eens krijgen.
    if (next && (next.updatedAt !== r.updatedAt || JSON.stringify(next) !== JSON.stringify(r))) {
      rows.push(next);
      different = true;
      if (next.position !== r.position || next.createdAt !== r.createdAt) reorder = true;
    } else rows.push(r);
    changed.delete(r.id);
  }
  rows.push(...changed.values());
  if (rows.length !== ch.total) return null;
  if (different || changed.size) {
    merged.rows = reorder || changed.size ? sortRows(rows) : rows;
    const self = data.related[data.id];
    if (self) merged.related = { ...data.related, [data.id]: { ...self, rows: merged.rows } };
  }

  // Reacties en voorbeelden kunnen veranderen zonder dat de velden van de rij veranderen.
  for (const id of [...ch.rows.map(r => r.id), ...ch.removed]) {
    const count = ch.commentCounts[id] ?? 0;
    if (count === (data.commentCounts?.[id] ?? 0)) continue;
    if (!merged.commentCounts || merged.commentCounts === data.commentCounts) merged.commentCounts = { ...data.commentCounts };
    if (count) merged.commentCounts[id] = count;
    else delete merged.commentCounts[id];
  }
  const previous = data.previews;
  if (previous && (ch.removed.some(id => id in previous) || Object.entries(ch.previews ?? {}).some(([id, value]) => value !== previous[id]))) {
    const previews = { ...data.previews, ...ch.previews };
    for (const id of ch.removed) delete previews[id];
    merged.previews = previews;
  }
  const times = data.time;
  if (times && (ch.removed.some(id => id in times) || Object.entries(ch.time ?? {}).some(([id, value]) => JSON.stringify(times[id]) !== JSON.stringify(value)))) {
    merged.time = { ...times, ...ch.time };
    for (const id of ch.removed) delete merged.time[id];
  }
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
