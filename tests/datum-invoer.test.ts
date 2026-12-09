import { describe, expect, it } from "vitest";
import { isoToNl, monthGrid, parseNlDate, parseNlTime, shiftDay, withinRange } from "@/lib/date-input-model";

describe("datumveld: altijd dag-maand-jaar", () => {
  it("toont JJJJ-MM-DD als dd-mm-jjjj", () => {
    expect(isoToNl("2026-12-09")).toBe("09-12-2026");
    expect(isoToNl("2026-12-09T10:00")).toBe("09-12-2026");
    expect(isoToNl("")).toBe("");
    expect(isoToNl(null)).toBe("");
  });

  it("leest wat je typt met de dag eerst", () => {
    expect(parseNlDate("09-12-2026")).toBe("2026-12-09");
    expect(parseNlDate("9-12-2026")).toBe("2026-12-09");
    expect(parseNlDate("9/12/2026")).toBe("2026-12-09");
    expect(parseNlDate("9.12.26")).toBe("2026-12-09");
    expect(parseNlDate("9 12 2026")).toBe("2026-12-09");
    expect(parseNlDate("09122026")).toBe("2026-12-09");
    expect(parseNlDate("091226")).toBe("2026-12-09");
    expect(parseNlDate("2026-12-09")).toBe("2026-12-09");
  });

  it("zonder jaar: dit jaar", () => {
    expect(parseNlDate("3-2", 2027)).toBe("2027-02-03");
    expect(parseNlDate("0302", 2027)).toBe("2027-02-03");
  });

  it("12-03 is 12 maart, niet 3 december", () => {
    expect(parseNlDate("12-03-2026")).toBe("2026-03-12");
  });

  it("weigert dagen die niet bestaan of geen datum zijn", () => {
    expect(parseNlDate("31-02-2026")).toBeNull();
    expect(parseNlDate("29-02-2026")).toBeNull();
    expect(parseNlDate("29-02-2028")).toBe("2028-02-29");
    expect(parseNlDate("13-13-2026")).toBeNull();
    expect(parseNlDate("morgen")).toBeNull();
    expect(parseNlDate("1-2-345")).toBeNull();
    expect(parseNlDate("  ")).toBe("");
  });

  it("tijd in 24 uur", () => {
    expect(parseNlTime("9")).toBe("09:00");
    expect(parseNlTime("930")).toBe("09:30");
    expect(parseNlTime("0930")).toBe("09:30");
    expect(parseNlTime("9:30")).toBe("09:30");
    expect(parseNlTime("9.30")).toBe("09:30");
    expect(parseNlTime("9u30")).toBe("09:30");
    expect(parseNlTime("9u")).toBe("09:00");
    expect(parseNlTime("9:3")).toBe("09:30");
    expect(parseNlTime("17:45")).toBe("17:45");
    expect(parseNlTime("24:00")).toBeNull();
    expect(parseNlTime("12:60")).toBeNull();
    expect(parseNlTime("5pm")).toBeNull();
    expect(parseNlTime("")).toBe("");
  });

  it("kalender begint op maandag", () => {
    const dec = monthGrid(2026, 12); // 1 december 2026 is een dinsdag
    expect(dec).toHaveLength(42);
    expect(dec[0]).toEqual({ iso: "2026-11-30", inMonth: false });
    expect(dec[1]).toEqual({ iso: "2026-12-01", inMonth: true });
    const jun = monthGrid(2026, 6); // 1 juni 2026 is een maandag
    expect(jun[0]).toEqual({ iso: "2026-06-01", inMonth: true });
  });

  it("dagen schuiven en grenzen", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(withinRange("2026-12-09", "2026-12-01", "2026-12-31")).toBe(true);
    expect(withinRange("2026-11-30", "2026-12-01")).toBe(false);
    expect(withinRange("2026-12-09", undefined, "2026-12-08T10:00")).toBe(false);
  });
});
