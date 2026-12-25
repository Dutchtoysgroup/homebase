import { describe, expect, it, vi } from "vitest";
import { actieKeuzes, actieLabel, kanSoorten, leesActie, meldSchermAan, nieuwInGroep, passendeSoorten, schermActies, type SchermDoel } from "@/lib/scherm-acties";

const V = "2026-12-22"; // dinsdag
const doel = (meer: Partial<SchermDoel> = {}): SchermDoel => ({
  titel: "Banner checken", n: 1,
  status: { keuzes: [{ id: "1", naam: "Mee bezig" }, { id: "2", naam: "Klaar", kleur: "green" }, { id: "3", naam: "Bijna klaar" }], zet: vi.fn() },
  deadline: { zet: vi.fn() },
  personen: { haal: async () => [], zet: vi.fn() },
  groepen: { keuzes: [{ id: "a", naam: "Deze week" }, { id: "b", naam: "Later" }], zet: vi.fn() },
  archiveer: vi.fn(),
  ...meer,
});
const wie = [{ id: "n", name: "Nikita van Dam" }, { id: "l", name: "Lotte Jansen" }];

describe("acties op een item in Ctrl+K (BO-10)", () => {
  it("leest de actie met zijn argument", () => {
    const kan = kanSoorten(doel());
    expect(leesActie("status klaar", kan)).toEqual({ soort: "status", rest: "klaar" });
    expect(leesActie("Deadline vrijdag", kan)).toEqual({ soort: "deadline", rest: "vrijdag" });
    expect(leesActie("toewijzen nik", kan)).toEqual({ soort: "persoon", rest: "nik" });
    expect(leesActie("toewijzen aan Nikita", kan)).toEqual({ soort: "persoon", rest: "Nikita" });
    expect(leesActie("naar groep later", kan)).toEqual({ soort: "groep", rest: "later" });
    expect(leesActie("statusupdate", kan)).toBeNull();
    expect(leesActie("banner", kan)).toBeNull();
  });
  it("de beste treffer staat eerst en voert precies die keuze uit", () => {
    const d = doel();
    const k = actieKeuzes(d, "status", "klaar", V, []);
    expect(k.map((x) => x.chip)).toEqual(["Klaar", "Bijna klaar"]);
    k[0]!.doe();
    expect(d.status!.zet).toHaveBeenCalledWith("2");
  });
  it("een deadline is een dag, geen halve zin", () => {
    const d = doel();
    actieKeuzes(d, "deadline", "vrijdag", V, [])[0]!.doe();
    expect(d.deadline!.zet).toHaveBeenCalledWith("2026-12-25", expect.any(String));
    expect(actieKeuzes(d, "deadline", "vrijdag doorgeven aan Kim", V, [])).toEqual([]);
    expect(actieKeuzes(d, "deadline", "", V, []).map((x) => x.key)).toEqual(["dl-2026-12-22", "dl-2026-12-23", "dl-2026-12-28"]);
    actieKeuzes(d, "deadline", "geen", V, [])[0]!.doe();
    expect(d.deadline!.zet).toHaveBeenLastCalledWith(null, "");
  });
  it("wijst toe op een deel van de naam, en kan leegmaken", () => {
    const d = doel();
    const k = actieKeuzes(d, "persoon", "nik", V, wie);
    expect(k.map((x) => x.chip)).toEqual(["Nikita van Dam"]);
    k[0]!.doe();
    expect(d.personen!.zet).toHaveBeenCalledWith(["n"], "Nikita van Dam");
    expect(actieKeuzes(d, "persoon", "niemand", V, wie)[0]!.key).toBe("pe-geen");
  });
  it("wat je niet mag, staat er niet", () => {
    expect(kanSoorten(doel({ status: undefined, archiveer: undefined, groepen: { keuzes: [{ id: "a", naam: "Enige" }], zet: vi.fn() } }))).toEqual(["deadline", "persoon"]);
    expect(leesActie("status klaar", ["deadline"])).toBeNull();
    expect(passendeSoorten(doel(), "dead")).toEqual(["deadline"]);
  });
  it("noemt het aantal bij meer items", () => {
    expect(actieLabel(doel({ titel: null, n: 12 }), "status")).toBe("Status (voor 12 items)…");
    expect(actieLabel(doel(), "archief")).toBe("Archiveren");
  });
  it("nieuw item in een groep", () => {
    const g = [{ id: "a", naam: "Deze week" }, { id: "b", naam: "Volgende week" }];
    expect(nieuwInGroep("nieuw item in deze", g).map((x) => x.id)).toEqual(["a"]);
    expect(nieuwInGroep("nieuw", g)).toHaveLength(2);
    expect(nieuwInGroep("nieuwsbrief", g)).toEqual([]);
    expect(nieuwInGroep("nieuw", g.slice(0, 1))).toEqual([]);
  });
  it("het bord gaat voor, het itempaneel vult aan", () => {
    const d1 = doel(), d2 = doel();
    const bord = { id: "x", naam: "Bord", groepen: [] };
    let opBord: SchermDoel | null = d1;
    const weg = [meldSchermAan(() => ({ bord, doel: opBord })), meldSchermAan(() => ({ doel: d2 }))];
    expect(schermActies(null)).toEqual({ bord, doel: d1 });
    opBord = null;
    expect(schermActies(null).doel).toBe(d2);
    weg.forEach((w) => w());
    expect(schermActies(null)).toEqual({ bord: undefined, doel: null });
  });
});
