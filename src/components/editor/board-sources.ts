"use client";

import { getBlockDatabasesAction } from "@/app/actions";
import { unpackBoard } from "@/lib/board-transfer";
import { MAX_DASHBOARD_BOARDS } from "@/lib/dashboard-model";
import type { DatabaseData } from "@/lib/databases";
import { computeRows } from "@/lib/db-compute";
import { withSelfRelated } from "@/lib/live-merge";

export type BlockSource = Pick<DatabaseData, "id" | "title" | "schema" | "rows" | "people" | "canEdit"> & {
  names: Record<string, string>;
};

type Waiter = { resolve: (source: BlockSource) => void; reject: (error: unknown) => void };
type Batch = Map<string, Waiter[]>;
let pending: Batch = new Map();

async function fetchSources(batch: Batch, ids: string[]) {
  let data;
  try {
    data = await getBlockDatabasesAction(ids);
  } catch (error) {
    for (const id of ids) for (const w of batch.get(id)!) w.reject(error);
    return;
  }
  const sources = new Map(data.map(d => [d.id, d]));
  for (const id of ids) {
    const waiting = batch.get(id)!;
    try {
      const packed = sources.get(id);
      if (!packed) throw new Error();
      // Elk blok past zijn eigen filters toe op dezelfde berekende rijen.
      const d = withSelfRelated(unpackBoard(packed));
      const names = Object.fromEntries(d.people.map(p => [p.id, p.name]));
      const { rows } = computeRows(d.rows, d.schema, { people: names, related: d.related });
      const source = { id, title: d.title, schema: d.schema, rows, people: d.people, names, canEdit: d.canEdit };
      for (const w of waiting) w.resolve(source);
    } catch (error) {
      for (const w of waiting) w.reject(error);
    }
  }
}

function flush() {
  const batch = pending;
  pending = new Map();
  const ids = [...batch.keys()];
  for (let i = 0; i < ids.length; i += MAX_DASHBOARD_BOARDS) {
    void fetchSources(batch, ids.slice(i, i + MAX_DASHBOARD_BOARDS));
  }
}

/** Bundel de blokken van één render of verversing. Bewaar geen resultaten of
 * lopende verzoeken, zodat herladen na een bewerking altijd nieuwe gegevens geeft. */
export function loadBlockDatabase(databaseId: string): Promise<BlockSource> {
  const id = databaseId.toLowerCase();
  return new Promise((resolve, reject) => {
    if (!pending.size) setTimeout(flush, 0);
    const waiting = pending.get(id);
    if (waiting) waiting.push({ resolve, reject });
    else pending.set(id, [{ resolve, reject }]);
  });
}
