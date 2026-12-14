import type { RelatedDb } from "./db-compute";
import { firstOfType, isSubitemRow, type Color as OptionColor } from "./db-model";
import { groupPropertyOf, isBoard } from "./board-model";

/**
 * De keuzelijst bij *Bord koppelen* (2.3), zoals in Monday: wat al gekoppeld is bovenaan, daaronder de items per
 * groep van het andere bord, met hun status. Zoeken op naam (wat met het woord begint, eerst). Subitems alleen als
 * ze al gekoppeld zijn: koppelen gaat over items.
 */

export interface RelationChoice {
  id: string;
  title: string;
  status: { name: string; color: OptionColor } | null;
}

export interface RelationChoiceGroup {
  id: string;
  name: string;
  color: OptionColor | null;
  items: RelationChoice[];
}

export interface RelationChoices {
  selected: RelationChoice[];
  groups: RelationChoiceGroup[];
  /** Er waren meer treffers dan getoond. */
  more: boolean;
}

const PER_GROUP = 25;
const TOTAL = 80;

export function relationChoices(rel: RelatedDb, query: string, selectedIds: string[]): RelationChoices {
  const schema = rel.schema;
  const status = firstOfType(schema, "status");
  const group = isBoard(schema) ? groupPropertyOf(schema) : undefined;
  const archived = new Set((group?.options ?? []).filter((o) => o.archive).map((o) => o.id));
  const q = query.trim().toLowerCase();
  const choice = (r: RelatedDb["rows"][number]): RelationChoice => {
    const o = status ? status.options?.find((x) => x.id === r.props[status.id]) : undefined;
    return { id: r.id, title: r.title || "Naamloos", status: o ? { name: o.name, color: o.color } : null };
  };
  const byId = new Map(rel.rows.map((r) => [r.id, r]));
  const selected = selectedIds.flatMap((id) => (byId.has(id) ? [choice(byId.get(id)!)] : []));

  const score = (title: string) => {
    if (!q) return 0;
    const t = title.toLowerCase();
    if (t.startsWith(q)) return 0;
    if (t.split(/[\s\-_/]+/).some((w) => w.startsWith(q))) return 1;
    return t.includes(q) ? 2 : -1;
  };
  const candidates = rel.rows
    // Gearchiveerde items (1.64) kies je niet meer; een koppeling die er al is, blijft wel zichtbaar.
    .filter((r) => !selectedIds.includes(r.id) && !isSubitemRow(schema, r.props) && !(group && archived.has(r.props[group.id] as string)))
    .map((r) => ({ r, s: score(r.title || "Naamloos") }))
    .filter((x) => x.s >= 0);
  if (q) candidates.sort((a, b) => a.s - b.s);

  const groups: RelationChoiceGroup[] = [];
  let total = 0;
  let more = false;
  const order = group?.options ?? [];
  const bucket = (id: string) => {
    let g = groups.find((x) => x.id === id);
    if (!g) {
      const o = order.find((x) => x.id === id);
      g = { id, name: o ? o.name || "Naamloos" : group ? "Zonder groep" : "", color: o?.color ?? null, items: [] };
      groups.push(g);
    }
    return g;
  };
  for (const { r } of candidates) {
    const g = bucket(group ? String(r.props[group.id] ?? "") : "");
    if (g.items.length >= PER_GROUP || total >= TOTAL) {
      more = true;
      continue;
    }
    g.items.push(choice(r));
    total++;
  }
  // Groepen in de volgorde van het bord (bij zoeken: de volgorde van de beste treffer).
  if (!q && group) groups.sort((a, b) => rank(order, a.id) - rank(order, b.id));
  return { selected, groups: groups.filter((g) => g.items.length), more };
}

const rank = (order: { id: string }[], id: string) => {
  const i = order.findIndex((o) => o.id === id);
  return i === -1 ? order.length : i;
};
