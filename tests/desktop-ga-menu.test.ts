import { describe, expect, it } from "vitest";
import { gaMenu, helpMenu, normalizeAccelerator, parseCommands, type FixedEntry } from "../desktop/src/ga-menu";
import { desktopMenuCommandos, isMenuToets } from "@/lib/desktop-menu";

/** Het Ga-menu en "Sneltoetsen…" van de desktop-app uit het commandoregister (batch 4S, besluit 48). */
const niets = () => {};
const vast: FixedEntry[] = [
  { label: "Werkplek", accelerator: "CmdOrCtrl+Shift+H", click: niets, covers: ["/", "/mijn-werk"] },
  { label: "Mijn werk", click: niets, covers: ["/mijn-werk"] },
  { label: "Snel vastleggen", click: niets },
  { label: "Notities & taken", accelerator: "CmdOrCtrl+Shift+T", click: niets, covers: ["/notities"] },
  { label: "Focus", accelerator: "CmdOrCtrl+Shift+F", click: niets, covers: ["/focus"] },
  { label: "Nieuwe pagina", accelerator: "CmdOrCtrl+Alt+N", click: niets },
  "separator",
  { label: "Terug", accelerator: "CmdOrCtrl+[", click: niets },
  { label: "Vooruit", accelerator: "CmdOrCtrl+]", click: niets },
];
const tekst = (m: ReturnType<typeof gaMenu>) => m.map((e) => ("type" in e ? "---" : e.accelerator ? `${e.label} [${e.accelerator}]` : e.label));

describe("Ga-menu uit het register (4S)", () => {
  it("de web-app stuurt de commando's met desktop uit het register, met namen via t()", () => {
    const lijst = desktopMenuCommandos();
    expect(lijst.map((c) => c.id)).toEqual(["ga.mijn-werk", "ga.inbox", "ga.notities", "ga.borden", "ga.focus", "hulp.toetsen"]);
    expect(lijst.find((c) => c.id === "hulp.toetsen")).toMatchObject({ label: "Sneltoetsen…", accelerator: "CmdOrCtrl+/", groep: "hulp" });
    expect(lijst.find((c) => c.id === "ga.mijn-werk")).toMatchObject({ label: "Naar Mijn werk", href: "/mijn-werk" });
    // De app neemt de lijst ongewijzigd over.
    expect(parseCommands(lijst)).toEqual(lijst);
  });

  it("zonder lijst (oude web-app) het menu van nu, en niets extra in Help", () => {
    expect(tekst(gaMenu(vast, null, niets, false))).toEqual([
      "Werkplek [CmdOrCtrl+Shift+H]", "Mijn werk", "Snel vastleggen", "Notities & taken [CmdOrCtrl+Shift+T]", "Focus [CmdOrCtrl+Shift+F]",
      "Nieuwe pagina [CmdOrCtrl+Alt+N]", "---", "Terug [CmdOrCtrl+[]", "Vooruit [CmdOrCtrl+]]",
    ]);
    expect(helpMenu(null, niets, false)).toEqual([]);
  });

  it("met lijst: eerst het register, dan de vaste onderdelen die het niet vervangt; Sneltoetsen… in Help", () => {
    const lijst = parseCommands(desktopMenuCommandos());
    expect(tekst(gaMenu(vast, lijst, niets, false))).toEqual([
      "Naar Mijn werk [CmdOrCtrl+Shift+H]", "Naar de Inbox", "Naar Notities & taken [CmdOrCtrl+Shift+T]", "Naar Borden", "Naar Focus [CmdOrCtrl+Shift+F]",
      "---", "Snel vastleggen", "Nieuwe pagina [CmdOrCtrl+Alt+N]", "---", "Terug [CmdOrCtrl+[]", "Vooruit [CmdOrCtrl+]]",
    ]);
    expect(tekst(helpMenu(lijst, niets, true))).toEqual(["Sneltoetsen… [CmdOrCtrl+/]", "---"]);
  });

  it("een klik voert het commando uit", () => {
    const gekozen: string[] = [];
    const m = gaMenu(vast, parseCommands(desktopMenuCommandos()), (c) => gekozen.push(c.id), false);
    const borden = m.find((e) => !("type" in e) && e.label === "Naar Borden");
    (borden as { click: () => void }).click();
    expect(gekozen).toEqual(["ga.borden"]);
  });

  it("botsende sneltoetsen: het vaste menu wint van het register, het register van een vast Ga-onderdeel", () => {
    const lijst = parseCommands([
      { id: "a.een", label: "Een", accelerator: "CmdOrCtrl+Z", groep: "ga" },
      { id: "a.twee", label: "Twee", accelerator: "CmdOrCtrl+Alt+N", groep: "ga" },
      { id: "a.drie", label: "Drie", accelerator: "CmdOrCtrl+Alt+N", groep: "ga" },
    ]);
    const m = tekst(gaMenu(vast, lijst, niets, false));
    expect(m.slice(0, 3)).toEqual(["Een", "Twee [CmdOrCtrl+Alt+N]", "Drie"]);
    expect(m).toContain("Nieuwe pagina");
    expect(m).toContain("Werkplek [CmdOrCtrl+Shift+H]");
  });

  it("controleert wat de web-app stuurt", () => {
    expect(parseCommands("x")).toBeNull();
    expect(parseCommands([])).toBeNull();
    const r = parseCommands([
      { id: "ga.x", label: "X", groep: "ga", href: "//evil.example", accelerator: "A" },
      { id: "Fout id", label: "Y", groep: "ga" },
      { id: "ga.y", label: "", groep: "ga" },
      { id: "ga.z", label: "Z", groep: "ga", href: "https://evil.example", accelerator: "CmdOrCtrl+Shift+Bla" },
    ]);
    expect(r).toEqual([{ id: "ga.x", label: "X", groep: "ga" }, { id: "ga.z", label: "Z", groep: "ga" }]);
    expect(normalizeAccelerator("Shift+CmdOrCtrl+H", true)).toBe("cmd+shift+h");
    expect(normalizeAccelerator("CmdOrCtrl+Shift+H", false)).toBe("ctrl+shift+h");
    expect(normalizeAccelerator("Shift+K", false)).toBeNull();
  });

  it("dubbel-filter: herkent de toetsaanslag van een menusneltoets", () => {
    const e = (key: string, code: string, m: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {}) => ({ key, code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });
    expect(isMenuToets("CmdOrCtrl+/", e("/", "Slash", { ctrlKey: true }), false)).toBe(true);
    expect(isMenuToets("CmdOrCtrl+/", e("/", "Slash", { metaKey: true }), true)).toBe(true);
    expect(isMenuToets("CmdOrCtrl+/", e("/", "Slash", { ctrlKey: true }), true)).toBe(false);
    expect(isMenuToets("CmdOrCtrl+Shift+H", e("H", "KeyH", { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(isMenuToets("CmdOrCtrl+Shift+H", e("h", "KeyH", { ctrlKey: true }), false)).toBe(false);
    // Ander toetsenbord: de code telt ook.
    expect(isMenuToets("CmdOrCtrl+/", e("-", "Slash", { ctrlKey: true }), false)).toBe(true);
  });
});
