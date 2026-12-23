import * as Y from "yjs";
import { kortZin } from "./verwijzen-model";
import { boardsOfBlock, LIVE_BLOCKS, uniqueBoards } from "./dashboard-model";

/** Naam van het Yjs-fragment waarin BlockNote de pagina bewaart. Niet wijzigen: bestaande pagina's gebruiken deze naam. */
export const FRAGMENT = "document-store";

/**
 * Haalt de platte tekst uit een paginadocument, voor de zoekindex (R70).
 * Elk blok komt op een eigen regel; verwijzingen (@) tellen mee met hun label.
 */
export function extractText(doc: Y.Doc): string {
  const lines: string[] = [];
  const walk = (node: Y.XmlElement | Y.XmlFragment | Y.XmlText, line: string[]): void => {
    if (node instanceof Y.XmlText) {
      for (const op of node.toDelta() as { insert: unknown }[]) {
        if (typeof op.insert === "string") line.push(op.insert);
        else if (op.insert instanceof Y.XmlElement) walk(op.insert, line);
      }
      return;
    }
    if (node instanceof Y.XmlElement) {
      const label = node.getAttribute("label");
      if (typeof label === "string" && label) line.push(label);
      // Elk "blockContainer" is een blok: tekst daarbinnen komt op een eigen regel.
      if (node.nodeName === "blockContainer") {
        const own: string[] = [];
        for (const child of node.toArray()) walk(child as Y.XmlElement, own);
        const text = own.join("").trim();
        if (text) lines.push(text);
        return;
      }
    }
    for (const child of node.toArray()) walk(child as Y.XmlElement, line);
    // Tabelcellen los van elkaar houden, zodat "Wie" en "Functie" aparte woorden blijven.
    if (node instanceof Y.XmlElement && (node.nodeName === "tableCell" || node.nodeName === "tableHeader")) line.push(" ");
  };
  const rest: string[] = [];
  walk(doc.getXmlFragment(FRAGMENT), rest);
  const tail = rest.join("").trim();
  if (tail) lines.push(tail);
  return lines.join("\n").slice(0, 200_000);
}

/** De regel waarin een document voor het eerst naar `targetId` verwijst, ingekort rond de verwijzing. Null als hij er niet staat, of als er verder niets op die regel staat (dan zegt de regel niets nieuws). */
export function zinMet(doc: Y.Doc, targetId: string): string | null {
  let tekst = "";
  let plek = -1;
  /** De tekst van de regel buiten de verwijzing zelf. */
  let rest = "";
  const lees = (node: unknown): void => {
    if (node instanceof Y.XmlText) {
      for (const op of node.toDelta() as { insert: unknown; attributes?: { link?: { href?: string } } }[]) {
        if (typeof op.insert !== "string") lees(op.insert);
        else {
          if (plek < 0 && op.attributes?.link?.href?.includes(targetId)) plek = tekst.length;
          tekst += op.insert;
          if (!op.attributes?.link?.href?.includes(targetId)) rest += op.insert;
        }
      }
    } else if (node instanceof Y.XmlElement) {
      // Een ingesprongen regel is een eigen regel.
      if (node.nodeName === "blockGroup") return;
      if (node.nodeName === "mention") {
        if (plek < 0 && node.getAttribute("targetId") === targetId) plek = tekst.length;
        const label = node.getAttribute("label");
        if (typeof label === "string" && node.getAttribute("targetId") !== targetId) rest += label;
        if (typeof label === "string") tekst += (["person", "team"].includes(node.getAttribute("kind") ?? "") ? "@" : "") + label;
        return;
      }
      for (const c of node.toArray()) lees(c);
      if (node.nodeName === "tableCell" || node.nodeName === "tableHeader") tekst += " ";
    }
  };
  const zoek = (node: Y.XmlElement | Y.XmlFragment): string | null => {
    for (const c of node.toArray()) {
      if (!(c instanceof Y.XmlElement)) continue;
      if (c.nodeName === "blockContainer") {
        tekst = "";
        plek = -1;
        rest = "";
        for (const kind of c.toArray()) lees(kind);
        if (plek >= 0 && /[\p{L}\p{N}]/u.test(rest)) return kortZin(tekst, plek);
      }
      const dieper = zoek(c);
      if (dieper) return dieper;
    }
    return null;
  };
  return zoek(doc.getXmlFragment(FRAGMENT));
}

export function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

export function fromBase64(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, "base64"));
}

/** Id's van personen (of teams) die op de pagina met @ genoemd worden, voor meldingen bij nieuwe vermeldingen. */
export function personMentions(doc: Y.Doc, soort: "person" | "team" = "person"): Set<string> {
  const out = new Set<string>();
  const walk = (node: Y.XmlElement | Y.XmlFragment | Y.XmlText): void => {
    if (node instanceof Y.XmlText) {
      for (const op of node.toDelta() as { insert: unknown }[]) if (op.insert instanceof Y.XmlElement) walk(op.insert);
      return;
    }
    if (node instanceof Y.XmlElement && node.nodeName === "mention") {
      const id = node.getAttribute("targetId");
      if (node.getAttribute("kind") === soort && typeof id === "string" && id) out.add(id);
      return;
    }
    for (const child of node.toArray()) walk(child as Y.XmlElement);
  };
  walk(doc.getXmlFragment(FRAGMENT));
  return out;
}

/**
 * Vaste "schrijver" van de beginstand. Een Yjs-wijziging is uniek door schrijver en volgnummer; met deze vaste
 * schrijver is de beginstand in elke browser en op de server precies dezelfde wijziging, en voegt Yjs ze samen.
 */
const SEED_CLIENT = 0x48_42_00_01;
let seedUpdate: Uint8Array | null = null;

/**
 * De beginstand van een leeg document: één lege regel, zoals BlockNote die zelf maakt. Altijd dezelfde bytes.
 *
 * Waarom: openen twee mensen tegelijk een lege (gedeelde) notitie, dan maakte elke editor zijn eigen eerste regel.
 * Dat gaf twee blokgroepen in één document; de editor voegde die samen door tekst opnieuw te schrijven, met dubbele
 * tekst en teruggekomen weggehaalde tekst tot gevolg.
 */
export function emptyDocSeed(): Uint8Array {
  if (seedUpdate) return seedUpdate;
  const d = new Y.Doc();
  d.clientID = SEED_CLIENT;
  const group = new Y.XmlElement("blockGroup");
  const container = new Y.XmlElement("blockContainer");
  const paragraph = new Y.XmlElement("paragraph");
  d.transact(() => {
    d.getXmlFragment(FRAGMENT).insert(0, [group]);
    group.insert(0, [container]);
    container.setAttribute("id", "initialBlockId");
    container.insert(0, [paragraph]);
    paragraph.setAttribute("backgroundColor", "default");
    paragraph.setAttribute("textAlignment", "left");
    paragraph.setAttribute("textColor", "default");
    // Ook de tekst zelf heeft één gedeelde identiteit nodig. Anders plakt ProseMirror bij het
    // verder typen twee gelijktijdig aangemaakte tekstknopen samen, soms in beide browsers.
    // Achteraan toevoegen houdt alle bestaande id's van de beginstand gelijk.
    paragraph.insert(0, [new Y.XmlText()]);
  });
  seedUpdate = Y.encodeStateAsUpdate(d);
  d.destroy();
  return seedUpdate;
}

/** Zet de vaste beginstand in een leeg document. Geeft terug of dat gebeurde. */
export function seedEmptyDoc(doc: Y.Doc, origin?: unknown): boolean {
  if (doc.getXmlFragment(FRAGMENT).length) return false;
  Y.applyUpdate(doc, emptyDocSeed(), origin);
  return true;
}

const textBlocks = new Set(["paragraph", "heading", "bulletListItem", "numberedListItem", "checkListItem"]);

/** Alleen lege tekstblokken zonder tekstknoop. De inhoud van bestaande regels blijft onaangeroerd. */
export function seedBlankLines(node: unknown): boolean {
  if (!(node instanceof Y.XmlFragment)) return false;
  if (node instanceof Y.XmlElement && textBlocks.has(node.nodeName) && !node.length) {
    node.insert(0, [new Y.XmlText()]);
    return true;
  }
  let changed = false;
  node.forEach((child) => { if (seedBlankLines(child)) changed = true; });
  return changed;
}

/** Alleen de maker van een nieuwe lege regel voegt de gedeelde tekstknoop toe, vóór het versturen.
 * Loop uitsluitend door toegevoegde blokken. Bij gewoon typen hoeft er niets te gebeuren. */
export function seedNewLines(doc: Y.Doc): () => void {
  const fragment = doc.getXmlFragment(FRAGMENT);
  const onChange: Parameters<typeof fragment.observeDeep>[0] = (events, transaction) => {
    if (!transaction.local) return;
    for (const event of events) {
      if (!(event instanceof Y.YXmlEvent)) continue;
      for (const { insert } of event.delta) if (Array.isArray(insert)) insert.forEach(seedBlankLines);
    }
  };
  fragment.observeDeep(onChange);
  return () => fragment.unobserveDeep(onChange);
}

/**
 * De borden die de live blokken op een pagina gebruiken (kalenders, werkblokken, grafieken en ingevoegde borden), voor
 * dashboards (1.59). Leest de props zoals de editor ze in het document zet; geen editor nodig.
 */
export function liveBoardIds(doc: Y.Doc): string[] {
  const found: string[] = [];
  const walk = (node: Y.XmlElement | Y.XmlFragment): void => {
    if (node instanceof Y.XmlElement && (LIVE_BLOCKS as readonly string[]).includes(node.nodeName.toLowerCase())) {
      found.push(...boardsOfBlock(node.nodeName, node.getAttributes() as Record<string, unknown>));
      return;
    }
    for (const child of node.toArray()) if (child instanceof Y.XmlElement) walk(child);
  };
  walk(doc.getXmlFragment(FRAGMENT));
  return uniqueBoards(found);
}

/** De borden die zelf als blok in een opgeslagen document staan (zoals `bordblokken` in page-filter.ts in de browser). */
export function bordblokkenInDoc(state: Uint8Array | null | undefined): string[] {
  if (!state?.length || !Buffer.from(state.buffer, state.byteOffset, state.byteLength).includes("databaseId")) return [];
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    const found: string[] = [];
    const walk = (node: Y.XmlElement | Y.XmlFragment): void => {
      if (node instanceof Y.XmlElement && node.nodeName === "database") found.push(String(node.getAttribute("databaseId") ?? ""));
      for (const child of node.toArray()) if (child instanceof Y.XmlElement) walk(child);
    };
    walk(doc.getXmlFragment(FRAGMENT));
    return uniqueBoards(found);
  } catch {
    return [];
  } finally {
    doc.destroy();
  }
}

/** De borden die de blokken in een opgeslagen document tonen (kalender, werkblok, grafiek, bord). */
export function boardsInDoc(state: Uint8Array | null | undefined): string[] {
  if (!state?.length) return [];
  // Het opgeslagen Yjs-formaat (encodeStateAsUpdate) schrijft attribuutnamen letterlijk.
  // Elk bordblok heeft een van deze velden nodig. Ook gewone tekst kan zo'n woord
  // bevatten, dus bij een treffer blijven we het document altijd echt uitlezen.
  const bytes = Buffer.from(state.buffer, state.byteOffset, state.byteLength);
  if (!bytes.includes("databaseId") && !bytes.includes("boards") && !bytes.includes("sources")) return [];
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    return liveBoardIds(doc);
  } catch {
    return [];
  } finally {
    doc.destroy();
  }
}
