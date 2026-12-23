import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { dictionary } from "@/components/editor/woordenboek";
import { eigenStap, stappenTerug } from "@/components/editor/eigen-stap";

/** Ctrl+Z meteen na het maken van een to-do of bord in de editor (PB-9), en de woorden in het menu achter / (PB-14). */
describe("een stap die de app zelf in de tekst zet", () => {
  const opzet = () => {
    const doc = new Y.Doc();
    const tekst = doc.getText("t");
    return { tekst, um: new Y.UndoManager(tekst, { captureTimeout: 60_000 }) };
  };

  it("gaat terug zonder mee te nemen wat je net typte", () => {
    const { tekst, um } = opzet();
    tekst.insert(0, "Folder nakijken");
    const n = eigenStap(um, () => tekst.insert(0, "[to-do] "));
    expect(n).toBe(1);
    stappenTerug(um, n);
    expect(tekst.toString()).toBe("Folder nakijken");
    // Opnieuw zou een verwijzing terugzetten naar een to-do die er niet meer is.
    expect(um.canRedo()).toBe(false);
    um.undo();
    expect(tekst.toString()).toBe("");
  });

  it("veranderde er niets in de tekst, dan gaat er ook niets terug", () => {
    const { tekst, um } = opzet();
    tekst.insert(0, "Tekst");
    stappenTerug(um, eigenStap(um, () => undefined));
    expect(tekst.toString()).toBe("Tekst");
    expect(eigenStap(undefined, () => undefined)).toBe(0);
  });
});

describe("het menu achter /", () => {
  it("gewone zinhoofdletters, en de vinkjeslijst vind je met checklist, todo en vinkje", () => {
    const menu = { ...dictionary.slash_menu, ...dictionary.multi_column.slash_menu } as Record<string, { title: string; aliases?: string[] }>;
    for (const item of Object.values(menu)) expect(item.title.slice(1), item.title).toBe(item.title.slice(1).toLocaleLowerCase("nl"));
    expect(menu.numbered_list!.title).toBe("Genummerde lijst");
    expect(menu.check_list!.aliases).toEqual(expect.arrayContaining(["checklist", "todo", "vinkje"]));
  });
});
