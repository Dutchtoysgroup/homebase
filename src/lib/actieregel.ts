/**
 * Van notitie naar actie (PB-3, PB-4, besluit 43): welke regels in de editor een to-do kunnen worden, en wat erin staat.
 * Los van React en van de editor; gebruikt door PageEditor en ActieKnop.
 */

export interface EditorDeel {
  type: string;
  text?: string;
  props?: Record<string, string>;
  /** Bij een link: de tekst ervan. */
  content?: { text?: string }[];
}
export interface EditorRegel {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content?: unknown;
  children: EditorRegel[];
}
export interface Actieregel {
  text: string;
  people: string[];
  pages: string[];
}

/** Zo lang mag de titel van een to-do zijn. */
export const MAX_REGEL = 300;

const delenVan = (block: Pick<EditorRegel, "content">) => (Array.isArray(block.content) ? (block.content as EditorDeel[]) : []);

/** De tekst van een regel, met de genoemde collega's en pagina's (een bord bepaalt waar het item komt). */
export function leesRegel(block: Pick<EditorRegel, "content">): Actieregel {
  const line: Actieregel = { text: "", people: [], pages: [] };
  for (const c of delenVan(block)) {
    if (c.type === "text") line.text += c.text ?? "";
    else if (c.type === "link") line.text += (c.content ?? []).map((x) => x.text ?? "").join("");
    else if (c.type === "mention" && c.props?.targetId) {
      if (c.props.kind === "person") line.people.push(c.props.targetId);
      else if (c.props.kind === "page") line.pages.push(c.props.targetId);
    }
  }
  return line;
}

/** Staat er al een to-do of item in deze regel? */
export const heeftActie = (block: Pick<EditorRegel, "content">) => delenVan(block).some((c) => c.type === "mention" && c.props?.kind === "task");

/** Elke gewone regel met tekst: ook een kop, een opsomming of een citaat. Code, tabellen en live blokken niet. */
export const kanTodoWorden = (block: Pick<EditorRegel, "type" | "content">) =>
  block.type !== "codeBlock" && Array.isArray(block.content) && !heeftActie(block) && leesRegel(block).text.trim().length > 0;

/** De regels die je samen omzet: de geselecteerde, of de regel waar de cursor staat. Een subregel telt één keer mee. */
export function actieregels(selectie: EditorRegel[] | undefined, cursor: EditorRegel): EditorRegel[] {
  const out = new Map<string, EditorRegel>();
  const walk = (blocks: EditorRegel[]) => {
    for (const b of blocks) {
      if (kanTodoWorden(b)) out.set(b.id, b);
      walk(b.children ?? []);
    }
  };
  if (selectie && selectie.length > 1) walk(selectie);
  else if (kanTodoWorden(cursor)) out.set(cursor.id, cursor);
  return [...out.values()];
}
