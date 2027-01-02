import { transferFields } from "./transfer-fields";
import type { DatabaseData } from "./databases";
import type { RelatedDb } from "./db-compute";
import type { Props, PropValue, Row } from "./db-model";

/**
 * Voor borden en notitielijsten en hun live updates, na de rechtencontrole.
 * Dezelfde kolomnamen, auteurs en tijdstippen komen bij grote borden duizenden keren voor.
 * Geef één JSON-tekst door zodat React niet ook alle losse waarden hoeft te verwerken.
 * Voor de API en kleine updates blijft het gewone rijformaat bestaan.
 */
type TransferRows = Row[] | string;
export type InitialRelated = Record<string, Omit<RelatedDb, "rows"> & { rows: TransferRows }>;
export type InitialBoard = Omit<DatabaseData, "rows" | "related"> & { rows: TransferRows; related: InitialRelated };
type PackedRow = [
  id: string, title: string, position: number, created: number, updated: number | null,
  creator: number, editor: number, columns: number, ...values: PropValue[],
];
const VALUE_OFFSET = 8; // Na de acht vaste velden van PackedRow.
type Payload = [columns: string[][], people: (string | null)[], rows: PackedRow[]];

// Bij importeren of tegelijk aanpassen hebben veel regels dezelfde tijd.
// Bewaar per veld alleen de laatste omzetting, ook voor een heel groot bord.
function lastTime<T extends number | string, R>(convert: (value: T) => R) {
  let previous: T;
  let result: R;
  return (value: T) => {
    if (previous !== value) {
      previous = value;
      result = convert(value);
    }
    return result;
  };
}

export function packRows(input: Row[]): TransferRows {
  if (input.length < 100) return input;
  const { keys: columns, indexFor } = transferFields();
  const people = new Map<string | null, number>();
  const author = (id: string | null) => {
    const known = people.get(id);
    if (known !== undefined) return known;
    const index = people.size;
    people.set(id, index);
    return index;
  };
  const rows: PackedRow[] = [];
  const createdTime = lastTime(Date.parse);
  const updatedTime = lastTime(Date.parse);
  for (const row of input) {
    // De database levert volledige metadata. Bij afwijkende rijen is het originele formaat veilig.
    if (row.position === undefined || row.createdBy === undefined || row.updatedBy === undefined) return input;
    const created = createdTime(row.createdAt);
    const updated = row.updatedAt === row.createdAt ? created : updatedTime(row.updatedAt);
    if (!Number.isFinite(created) || !Number.isFinite(updated)) return input;
    const keys = Object.keys(row.props);
    // De volgorde én de aanwezige velden mogen per item verschillen, ook bij subitems.
    // Eén array op de juiste lengte. Geen tweede lijst van alle waarden
    // en geen groei van de array bij het kopiëren van de kolommen.
    const packed = new Array(VALUE_OFFSET + keys.length) as PackedRow;
    packed[0] = row.id;
    packed[1] = row.title;
    packed[2] = row.position;
    packed[3] = created;
    packed[4] = updated === created ? null : updated;
    packed[5] = author(row.createdBy);
    packed[6] = author(row.updatedBy);
    packed[7] = indexFor(keys);
    for (let j = 0; j < keys.length; j++) packed[VALUE_OFFSET + j] = row.props[keys[j]!];
    rows.push(packed);
  }
  const payload: Payload = [columns, [...people.keys()], rows];
  return JSON.stringify(payload);
}

export function unpackRows(input: TransferRows): Row[] {
  if (typeof input !== "string") return input;
  const [columns, people, packed]: Payload = JSON.parse(input);
  const createdTime = lastTime((time: number) => new Date(time).toISOString());
  const updatedTime = lastTime((time: number) => new Date(time).toISOString());
  return packed.map((row): Row => {
    const [id, title, position, created, updated, creator, editor, index] = row;
    const createdAt = createdTime(created);
    const keys = columns[index]!;
    const props: Props = {};
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;
      const value = row[i + VALUE_OFFSET]!;
      if (key === "__proto__") {
        Object.defineProperty(props, key, { value, enumerable: true, writable: true, configurable: true });
      } else {
        props[key] = value;
      }
    }
    return {
      position, id, title, props, createdAt, updatedAt: updated === null ? createdAt : updatedTime(updated),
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
