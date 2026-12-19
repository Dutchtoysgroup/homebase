import type { DatabaseData } from "./databases";
import type { RelatedDb } from "./db-compute";
import type { Props, PropValue, Row } from "./db-model";

/**
 * Voor de eerste weergave van zelfstandige en ingesloten borden en notitielijsten, na de rechtencontrole.
 * Dezelfde kolomnamen, auteurs en tijdstippen komen bij grote borden duizenden keren voor.
 * Geef één JSON-tekst door zodat React niet ook alle losse waarden hoeft te verwerken.
 * Voor de API en live wijzigingen blijft het gewone rijformaat bestaan.
 */
type TransferRows = Row[] | string;
export type InitialRelated = Record<string, Omit<RelatedDb, "rows"> & { rows: TransferRows }>;
export type InitialBoard = Omit<DatabaseData, "rows" | "related"> & { rows: TransferRows; related: InitialRelated };
type PackedRow = [
  id: string, title: string, position: number, created: number, updated: number | null,
  creator: number, editor: number, columns: number, ...values: PropValue[],
];
type Payload = [columns: string[][], people: (string | null)[], rows: PackedRow[]];

function packRows(input: Row[]): TransferRows {
  if (input.length < 100) return input;
  const columns: string[][] = [];
  const columnIndex = new Map<string, number>();
  const people = new Map<string | null, number>();
  const author = (id: string | null) => {
    if (!people.has(id)) people.set(id, people.size);
    return people.get(id)!;
  };
  const rows: PackedRow[] = [];
  for (const row of input) {
    // De database levert volledige metadata. Bij afwijkende rijen is het originele formaat veilig.
    if (row.position === undefined || row.createdBy === undefined || row.updatedBy === undefined) return input;
    const created = Date.parse(row.createdAt);
    const updated = Date.parse(row.updatedAt);
    if (!Number.isFinite(created) || !Number.isFinite(updated)) return input;
    const keys = Object.keys(row.props);
    // De volgorde én de aanwezige velden mogen per item verschillen, ook bij subitems.
    const signature = JSON.stringify(keys);
    let index = columnIndex.get(signature);
    if (index === undefined) {
      index = columns.push(keys) - 1;
      columnIndex.set(signature, index);
    }
    rows.push([row.id, row.title, row.position, created, updated === created ? null : updated,
      author(row.createdBy), author(row.updatedBy), index, ...Object.values(row.props)]);
  }
  const payload: Payload = [columns, [...people.keys()], rows];
  return JSON.stringify(payload);
}

function unpackRows(input: TransferRows): Row[] {
  if (typeof input !== "string") return input;
  const [columns, people, packed]: Payload = JSON.parse(input);
  return packed.map(([id, title, position, created, updated, creator, editor, index, ...values]): Row => {
    const createdAt = new Date(created).toISOString();
    const props: Props = Object.fromEntries(columns[index]!.map((key, i) => [key, values[i]!]));
    return {
      position, id, title, props, createdAt, updatedAt: updated === null ? createdAt : new Date(updated).toISOString(),
      createdBy: people[creator], updatedBy: people[editor],
    };
  });
}

/** Een klein bord kan naar een grote database verwijzen. Behandel elke bron apart. */
export function packRelated(related: DatabaseData["related"]): InitialRelated {
  let result: InitialRelated = related;
  for (const [id, source] of Object.entries(related)) {
    const rows = packRows(source.rows);
    if (rows === source.rows) continue;
    if (result === related) result = { ...related };
    result[id] = { ...source, rows };
  }
  return result;
}

export function unpackRelated(related: InitialRelated): DatabaseData["related"] {
  if (!Object.values(related).some(source => typeof source.rows === "string")) return related as DatabaseData["related"];
  return Object.fromEntries(Object.entries(related).map(([id, source]) => [id, { ...source, rows: unpackRows(source.rows) }]));
}

export function packBoard(data: DatabaseData): InitialBoard {
  const rows = packRows(data.rows);
  const related = packRelated(data.related);
  return rows === data.rows && related === data.related ? data : { ...data, rows, related };
}

export function unpackBoard(data: InitialBoard): DatabaseData {
  const rows = unpackRows(data.rows);
  const related = unpackRelated(data.related);
  return rows === data.rows && related === data.related ? data as DatabaseData : { ...data, rows, related };
}
