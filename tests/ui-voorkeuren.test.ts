import { describe, expect, it } from "vitest";
import { parseMyWorkOpen, parseNotesPrefs, serializeMyWorkOpen, serializeNotesPrefs } from "@/lib/ui-prefs";

// Besluit 12 (F2): UI-voorkeuren in een cookie, zodat de server ze al goed tekent.
describe("UI-voorkeuren in een cookie", () => {
  it("Mijn werk: open en dicht per vak heen en terug", () => {
    const value = serializeMyWorkOpen({ later: true, today: false });
    expect(value).toBe("today.0~later.1");
    expect(parseMyWorkOpen(value)).toEqual({ later: true, today: false });
    // Te laat klapt nooit dicht: een oude keuze daarvoor telt niet meer.
    expect(serializeMyWorkOpen({ overdue: false, later: true })).toBe("later.1");
    expect(parseMyWorkOpen("overdue.0~later.1")).toEqual({ later: true });
  });

  it("Mijn werk: rommel en onbekende vakken vallen weg", () => {
    expect(parseMyWorkOpen("later.1~bestaatniet.1~none.x~today")).toEqual({ later: true });
    expect(parseMyWorkOpen(undefined)).toEqual({});
    expect(parseMyWorkOpen("%E0%A4%A")).toEqual({});
  });

  const db = "3f2b6a1e-1111-4222-8333-944455556666";

  it("Notities: gekozen lijst, zijbalk, weergaven en groepen heen en terug", () => {
    const prefs = { db, list: "list:abc_1", side: false, views: { "list:abc_1": "board" as const }, closed: ["done-group"], sorts: { all: "due" } };
    expect(parseNotesPrefs(serializeNotesPrefs(prefs), db)).toEqual(prefs);
  });

  it("Notities: een cookie van een andere database of in een vreemde vorm telt niet", () => {
    const value = serializeNotesPrefs({ db, list: "today" });
    expect(parseNotesPrefs(value, "aaaaaaaa-1111-4222-8333-944455556666")).toBeNull();
    expect(parseNotesPrefs("niet-json", db)).toBeNull();
    expect(parseNotesPrefs(encodeURIComponent(JSON.stringify({ db: "x", list: "today" })), db)).toBeNull();
    const vreemd = parseNotesPrefs(encodeURIComponent(JSON.stringify({ db, list: "<script>", side: "ja", views: { all: "tabel" }, closed: [1, "ok"] })), db);
    expect(vreemd).toEqual({ db, closed: ["ok"] });
  });

  it("Notities: te veel lijsten past nog in één cookie", () => {
    const views = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`list:lijst${i}`, "board" as const]));
    const value = serializeNotesPrefs({ db, list: "today", side: true, views, closed: ["done-group"] });
    expect(value.length).toBeLessThan(3100);
    expect(parseNotesPrefs(value, db)).toMatchObject({ db, list: "today", side: true });
  });

  it("Notities zonder to-do's bewaart zijn keuzes apart, ook als de cookie te vol raakt", () => {
    const prefs = { db, list: "today", side: true, nieuw: { list: "person:abc", views: { inbox: "board" as const }, sorts: { inbox: "title" } } };
    expect(parseNotesPrefs(serializeNotesPrefs(prefs), db)).toEqual(prefs);
    const views = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`list:lijst${i}`, "board" as const]));
    const vol = parseNotesPrefs(serializeNotesPrefs({ db, list: "today", side: false, views, nieuw: { list: "pinned", views } }), db);
    expect(vol).toMatchObject({ list: "today", side: false, nieuw: { list: "pinned" } });
  });
});
