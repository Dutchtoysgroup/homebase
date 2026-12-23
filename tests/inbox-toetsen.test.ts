import { describe, expect, it } from "vitest";
import { INBOX_TOETSEN, actieVoor, metToets, toonActie, type InboxActie } from "@/components/inbox/toetsen";
import { commando } from "@/lib/commandos";
import { t } from "@/lib/teksten";

/** Inbox naar nul op het commandoregister (batch 4S): dezelfde toetsen als vóór 4S, nu uit src/lib/commandos.ts. */
const k = (key: string, m: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...m });

describe("toetsen van Inbox naar nul (4S)", () => {
  it("geeft dezelfde actie per toets als de eigen lijst van vóór het register", () => {
    const voorheen: [string, InboxActie][] = [
      ["j", "volgende"], ["J", "volgende"], ["ArrowDown", "volgende"],
      ["k", "vorige"], ["ArrowUp", "vorige"],
      ["e", "afhandelen"], [" ", "afhandelen"],
      ["l", "later"], ["h", "later"],
      ["r", "antwoorden"], ["Enter", "openen"],
      ["ArrowRight", "uitklappen"], ["ArrowLeft", "inklappen"], ["Home", "eerste"], ["End", "laatste"],
      ["/", "zoeken"], ["?", "hulp"],
    ];
    for (const [key, actie] of voorheen) expect(actieVoor(k(key)), key).toBe(actie);
    expect(actieVoor(k("z", { ctrlKey: true }))).toBe("ongedaan");
    expect(actieVoor(k("z", { metaKey: true }))).toBe("ongedaan");
    expect(actieVoor(k("z", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(actieVoor(k("j", { ctrlKey: true }))).toBeNull();
    expect(actieVoor(k("j", { altKey: true }))).toBeNull();
    // M is Mijn dag, zoals in Mijn werk (toetsafspraak 3.2). N bestaat niet in Inbox naar nul.
    expect(actieVoor(k("m"))).toBe("mijnDag");
    expect(actieVoor(k("n"))).toBeNull();
  });

  it("haalt toetsen uit het register; wat alleen hier bestaat, staat er met scope inbox", () => {
    for (const d of INBOX_TOETSEN) expect(d.toetsen).toEqual(commando(d.commando)?.toetsen);
    for (const id of ["inbox.uitklappen", "inbox.inklappen", "inbox.eerste", "inbox.laatste"]) expect(commando(id)?.scopes).toEqual(["inbox"]);
    expect(INBOX_TOETSEN.find((d) => d.actie === "volgende")?.label).toBe(commando("lijst.volgende")?.label);
    expect(t(INBOX_TOETSEN.find((d) => d.actie === "afhandelen")!.label)).toBe("Afhandelen (alle meldingen van het item)");
  });

  it("toont de toetsen zoals het register", () => {
    const d = (a: InboxActie) => INBOX_TOETSEN.find((x) => x.actie === a)!;
    expect(toonActie(d("volgende"), false)).toEqual(["J", "↓"]);
    expect(toonActie(d("ongedaan"), false)).toEqual(["Ctrl", "Z"]);
    expect(toonActie(d("ongedaan"), true)).toEqual(["⌘", "Z"]);
    expect(metToets("Antwoorden", "antwoorden")).toBe("Antwoorden (R)");
    expect(metToets("Uitklappen", "uitklappen")).toBe("Uitklappen (→)");
  });
});
