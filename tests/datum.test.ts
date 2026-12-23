import { describe, expect, it } from "vitest";
import { amsterdam, dagInfo, dayClass, formatDay, leesDag, plusDagen, snelDagen, vandaag } from "@/lib/datum";
import { dayLabel } from "@/lib/notes-model";

// Zaterdag 19 december 2026.
const TODAY = "2026-12-19";

describe("formatDay (F1: één datumnotatie)", () => {
  it("zegt vandaag, morgen en gisteren, anders weekdag, dag en maand", () => {
    expect(formatDay("2026-12-19", { today: TODAY })).toBe("Vandaag");
    expect(formatDay("2026-12-20", { today: TODAY })).toBe("Morgen");
    expect(formatDay("2026-12-18", { today: TODAY })).toBe("Gisteren");
    expect(formatDay("2026-12-25", { today: TODAY })).toBe("vr 25 dec");
    expect(formatDay("2026-12-13", { today: TODAY })).toBe("zo 13 dec");
    expect(formatDay("2026-03-01", { today: TODAY })).toBe("zo 1 mrt");
  });

  it("met een kleine letter midden in een zin", () => {
    expect(formatDay("2026-12-20", { today: TODAY, inZin: true })).toBe("morgen");
    expect(formatDay("2026-12-25", { today: TODAY, inZin: true })).toBe("vr 25 dec");
  });

  it("zet het jaar erbij als het een ander jaar is, ook over de jaargrens", () => {
    expect(formatDay("2027-01-04", { today: TODAY })).toBe("ma 4 jan 2027");
    expect(formatDay("2025-12-24", { today: TODAY })).toBe("wo 24 dec 2025");
    // Op oudejaarsdag is 1 januari gewoon morgen, en op nieuwjaarsdag is 31 december gisteren.
    expect(formatDay("2027-01-01", { today: "2026-12-31" })).toBe("Morgen");
    expect(formatDay("2026-12-31", { today: "2027-01-01" })).toBe("Gisteren");
    expect(formatDay("2026-12-30", { today: "2027-01-01" })).toBe("wo 30 dec 2026");
    expect(formatDay("2027-01-02", { today: "2026-12-31" })).toBe("za 2 jan 2027");
  });

  it("toont een tijd als die er is", () => {
    expect(formatDay("2026-12-19T15:00", { today: TODAY })).toBe("Vandaag 15:00");
    expect(formatDay("2026-12-25T09:30", { today: TODAY })).toBe("vr 25 dec 09:30");
    expect(formatDay("2026-12-25", { today: TODAY, time: "09:30" })).toBe("vr 25 dec 09:30");
    expect(formatDay("2026-12-25T09:30", { today: TODAY, tijd: false })).toBe("vr 25 dec");
    // Een tijdstempel: alleen de tijd als het vandaag is.
    expect(formatDay("2026-12-19T08:15:00Z", { today: TODAY, tijd: "vandaag" })).toBe("Vandaag 09:15");
    expect(formatDay("2026-12-18T08:15:00Z", { today: TODAY, tijd: "vandaag" })).toBe("Gisteren");
  });

  it("rekent een moment om naar Amsterdam, ook rond middernacht", () => {
    // 23:30 UTC is in de winter al de volgende dag in Amsterdam (00:30).
    expect(leesDag("2026-12-18T23:30:00Z")).toEqual({ day: "2026-12-19", time: "00:30" });
    expect(formatDay("2026-12-18T23:30:00Z", { today: TODAY })).toBe("Vandaag 00:30");
    expect(formatDay(new Date("2026-12-18T23:30:00Z"), { today: TODAY })).toBe("Vandaag 00:30");
    expect(formatDay(Date.parse("2026-12-18T22:59:00Z"), { today: TODAY })).toBe("Gisteren 23:59");
    // In de zomer is het verschil twee uur.
    expect(leesDag("2026-07-01T22:30:00Z")).toEqual({ day: "2026-07-02", time: "00:30" });
    expect(leesDag("2026-07-01T21:30:00Z")).toEqual({ day: "2026-07-01", time: "23:30" });
    // Een verschuiving in de tekst telt ook.
    expect(leesDag("2026-12-19T00:30:00+01:00")).toEqual({ day: "2026-12-19", time: "00:30" });
    // Oudejaarsavond 23:30 UTC is in Amsterdam al nieuwjaarsdag.
    expect(formatDay("2026-12-31T23:30:00Z", { today: "2027-01-01" })).toBe("Vandaag 00:30");
    expect(amsterdam(new Date("2026-12-31T23:30:00Z")).day).toBe("2027-01-01");
    expect(vandaag(new Date("2026-12-18T23:30:00Z"))).toBe("2026-12-19");
  });

  it("leest een dag zonder tijdzone als een dag, niet als middernacht UTC", () => {
    expect(leesDag("2026-12-19")).toEqual({ day: "2026-12-19", time: null });
    expect(leesDag("2026-12-19T23:30")).toEqual({ day: "2026-12-19", time: "23:30" });
    expect(leesDag(null)).toBeNull();
    expect(leesDag("")).toBeNull();
    expect(leesDag("geen datum")).toBeNull();
    expect(formatDay(undefined, { today: TODAY })).toBe("");
  });

  it("weet of een deadline te laat is, en geeft de klasse voor rood", () => {
    expect(dagInfo("2026-12-18", { today: TODAY })?.late).toBe(true);
    expect(dagInfo("2026-12-19T00:01", { today: TODAY })?.late).toBe(false);
    expect(dagInfo("2026-12-20", { today: TODAY })?.late).toBe(false);
    expect(dayClass(dagInfo("2026-12-13", { today: TODAY }))).toBe("rij-datum is-late");
    expect(dayClass(dagInfo("2026-12-19", { today: TODAY }))).toBe("rij-datum is-today");
    expect(dayClass(dagInfo("2026-12-25", { today: TODAY }))).toBe("rij-datum");
    // Afgevinkt of een tijdstempel: nooit rood.
    expect(dayClass(dagInfo("2026-12-13", { today: TODAY }), { open: false })).toBe("rij-datum");
    expect(dayClass(dagInfo("2026-12-13", { today: TODAY }), { deadline: false })).toBe("rij-datum");
    expect(dayClass(null)).toBe("rij-datum");
  });

  it("telt dagen zonder last van zomer- en wintertijd", () => {
    expect(plusDagen("2026-03-28", 1)).toBe("2026-03-29");
    expect(plusDagen("2026-03-29", 1)).toBe("2026-03-30");
    expect(plusDagen("2026-10-25", 1)).toBe("2026-10-26");
    expect(plusDagen("2026-12-31", 1)).toBe("2027-01-01");
    expect(plusDagen("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("dayLabel (Notities) gebruikt dezelfde notatie", () => {
    expect(dayLabel("2026-12-20", TODAY)).toBe(formatDay("2026-12-20", { today: TODAY }));
    expect(dayLabel("2027-01-04", TODAY)).toBe("ma 4 jan 2027");
  });

  it("de snelkeuzes: vandaag, morgen en de eerstvolgende maandag", () => {
    expect(snelDagen("2026-12-23").map((d) => d.day)).toEqual(["2026-12-23", "2026-12-24", "2026-12-28"]);
    // Op zondag is dat morgen, op maandag een week later.
    expect(snelDagen("2026-12-27")[2]!.day).toBe("2026-12-28");
    expect(snelDagen("2026-12-28")[2]!.day).toBe("2027-01-04");
  });
});
