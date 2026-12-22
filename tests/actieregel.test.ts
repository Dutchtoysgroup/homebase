import { describe, expect, it } from "vitest";
import { actieregels, kanTodoWorden, leesRegel, type EditorRegel } from "@/lib/actieregel";

// Van notitie naar actie (PB-3, PB-4, besluit 43): elke regel in de editor kan een to-do worden.
const regel = (id: string, type: string, content: unknown, children: EditorRegel[] = []): EditorRegel => ({ id, type, props: {}, content, children });
const tekst = (text: string) => [{ type: "text", text }];
const taak = [{ type: "mention", props: { kind: "task", targetId: "x" } }, { type: "text", text: " " }];

describe("een regel uit de tekst wordt een to-do", () => {
  it("elke gewone regel met tekst kan, code, tabellen en lege regels niet", () => {
    for (const type of ["paragraph", "heading", "bulletListItem", "numberedListItem", "checkListItem", "quote", "toggleListItem"]) expect(kanTodoWorden(regel("a", type, tekst("Bellen")))).toBe(true);
    expect(kanTodoWorden(regel("a", "codeBlock", tekst("x = 1")))).toBe(false);
    expect(kanTodoWorden(regel("a", "table", { type: "tableContent" }))).toBe(false);
    expect(kanTodoWorden(regel("a", "paragraph", tekst("  ")))).toBe(false);
    expect(kanTodoWorden(regel("a", "paragraph", taak))).toBe(false);
  });
  it("leest tekst, links, collega's en borden", () => {
    expect(leesRegel(regel("a", "paragraph", [
      { type: "text", text: "Bel " }, { type: "link", content: [{ text: "de drukker" }] }, { type: "text", text: " " },
      { type: "mention", props: { kind: "person", targetId: "p1" } }, { type: "mention", props: { kind: "page", targetId: "b1" } },
    ]))).toEqual({ text: "Bel de drukker ", people: ["p1"], pages: ["b1"] });
  });
  it("de regel met de cursor, of alle geselecteerde regels (subregels één keer)", () => {
    const sub = regel("c", "bulletListItem", tekst("sub"));
    const a = regel("a", "paragraph", tekst("een"), [sub]);
    const b = regel("b", "paragraph", tekst(""));
    expect(actieregels(undefined, a).map((x) => x.id)).toEqual(["a"]);
    expect(actieregels([a, sub, b], a).map((x) => x.id)).toEqual(["a", "c"]);
    expect(actieregels(undefined, b)).toEqual([]);
  });
});
