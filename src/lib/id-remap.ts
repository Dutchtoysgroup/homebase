import * as Y from "yjs";
import { FRAGMENT } from "./yjs-text";

/**
 * Id's omzetten bij het dupliceren van een pagina met subpagina's. Een kopie moet naar zijn eigen subpagina's,
 * databases, rijen en bestanden wijzen, niet naar die van het origineel. Id's zijn uuid's, dus overal vervangen
 * waar ze letterlijk staan is veilig: een uuid komt nergens per ongeluk voor.
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export type IdMap = ReadonlyMap<string, string>;

export function remapString(s: string, map: IdMap): string {
  return s.replace(UUID, (m) => map.get(m.toLowerCase()) ?? m);
}

/** Elke uuid in een JSON-waarde (databaseschema, rijwaarden, sjabloonverwijzingen) vervangen. */
export function remapJson<T>(value: T, map: IdMap): T {
  if (value === null || value === undefined) return value;
  return JSON.parse(remapString(JSON.stringify(value), map)) as T;
}

/**
 * Attributen in het Yjs-document van een pagina omzetten: database-blokken (`databaseId`), bestanden
 * (`/api/files/<id>`) en verwijzingen naar pagina's (`targetId`). Geeft het aantal gewijzigde attributen terug.
 */
export function remapDoc(doc: Y.Doc, map: IdMap): number {
  let changed = 0;
  const visit = (node: Y.XmlElement | Y.XmlFragment | Y.XmlText): void => {
    if (node instanceof Y.XmlText) {
      for (const op of node.toDelta() as { insert: unknown }[]) if (op.insert instanceof Y.XmlElement) visit(op.insert);
      return;
    }
    if (node instanceof Y.XmlElement) {
      for (const [key, value] of Object.entries(node.getAttributes())) {
        if (typeof value !== "string") continue;
        const next = remapString(value, map);
        if (next !== value) {
          node.setAttribute(key, next);
          changed++;
        }
      }
    }
    for (const child of node.toArray()) visit(child as Y.XmlElement);
  };
  doc.transact(() => visit(doc.getXmlFragment(FRAGMENT)));
  return changed;
}
