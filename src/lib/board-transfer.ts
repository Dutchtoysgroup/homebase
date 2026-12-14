import type { DatabaseData } from "./databases";
import type { Props, PropValue, Row } from "./db-model";

/**
 * Alleen voor de eerste weergave van een bord of de notitielijst, ná getDatabase en de rechtencontrole.
 * Dezelfde kolomnamen, auteurs en tijdstippen komen bij grote borden duizenden keren voor.
 * Geef één JSON-tekst door zodat React niet ook alle losse waarden hoeft te verwerken.
 * Voor de API, live wijzigingen en ingesloten borden blijft het gewone rijformaat bestaan.
 */
export type InitialBoard = Omit<DatabaseData, "rows"> & { rows: Row[] | string };
type PackedRow = [
  id: string, title: string, position: number, created: number, updated: number | null,
  creator: number, editor: number, columns: number, ...values: PropValue[],
];
type Payload = [columns: string[][], people: (string | null)[], rows: PackedRow[]];

export function packBoard(data: DatabaseData): InitialBoard {
  if (data.rows.length < 100) return data;
  const columns: string[][] = [];
  const columnIndex = new Map<string, number>();
  const people = new Map<string | null, number>();
  const author = (id: string | null) => {
    if (!people.has(id)) people.set(id, people.size);
    return people.get(id)!;
  };
  const rows: PackedRow[] = [];
  for (const row of data.rows) {
    // De database levert volledige metadata. Bij afwijkende rijen is het originele formaat veilig.
    if (row.position === undefined || row.createdBy === undefined || row.updatedBy === undefined) return data;
    const created = Date.parse(row.createdAt);
    const updated = Date.parse(row.updatedAt);
    if (!Number.isFinite(created) || !Number.isFinite(updated)) return data;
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
  return { ...data, rows: JSON.stringify(payload) };
}

export function unpackBoard(data: InitialBoard): DatabaseData {
  if (typeof data.rows !== "string") return data as DatabaseData;
  const [columns, people, packed]: Payload = JSON.parse(data.rows);
  const rows = packed.map(([id, title, position, created, updated, creator, editor, index, ...values]): Row => {
    const createdAt = new Date(created).toISOString();
    const props: Props = Object.fromEntries(columns[index]!.map((key, i) => [key, values[i]!]));
    return {
      position, id, title, props, createdAt, updatedAt: updated === null ? createdAt : new Date(updated).toISOString(),
      createdBy: people[creator], updatedBy: people[editor],
    };
  });
  return { ...data, rows };
}
