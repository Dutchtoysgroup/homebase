import { describe, expect, it } from "vitest";
import { shouldShowUpdate, versionsNewerThan, type ReminderInput } from "@/lib/update-reminder";

const releases = (n: number) => Array.from({ length: n }, (_, i) => `1.${i + 1}.0`); // 1.1.0 … 1.n.0
const base: ReminderInput = { reminder: "elke", current: "1.0.0", versions: [], dismissed: null, lastShownDay: null, today: "2026-11-30", shownThisSession: false };

describe("updatemelding", () => {
  it("telt alleen nieuwere, unieke versies", () => {
    expect(versionsNewerThan(["1.2.0", "1.2.0", "1.1.0", "0.9.0", ""], "1.1.0")).toBe(1);
  });

  it("toont niets zonder nieuwere versie", () => {
    for (const reminder of ["elke", "tien", "dagelijks"] as const) {
      expect(shouldShowUpdate({ ...base, reminder, versions: ["1.0.0", "0.9.0"] })).toBe(false);
    }
  });

  it("elke: bij elke nieuwe versie, weggeklikt pas weer bij de volgende", () => {
    expect(shouldShowUpdate({ ...base, versions: releases(1) })).toBe(true);
    expect(shouldShowUpdate({ ...base, versions: releases(1), dismissed: "1.1.0" })).toBe(false);
    expect(shouldShowUpdate({ ...base, versions: releases(2), dismissed: "1.1.0" })).toBe(true);
  });

  it("tien: pas bij tien nieuwe versies sinds de app of de laatste melding", () => {
    expect(shouldShowUpdate({ ...base, reminder: "tien", versions: releases(9) })).toBe(false);
    expect(shouldShowUpdate({ ...base, reminder: "tien", versions: releases(10) })).toBe(true);
    expect(shouldShowUpdate({ ...base, reminder: "tien", versions: releases(15), dismissed: "1.10.0" })).toBe(false);
    expect(shouldShowUpdate({ ...base, reminder: "tien", versions: releases(20), dismissed: "1.10.0" })).toBe(true);
    // Een oude weggeklikte versie (de app is intussen bijgewerkt) telt niet: dan vanaf de app zelf.
    expect(shouldShowUpdate({ ...base, reminder: "tien", current: "1.5.0", versions: releases(15), dismissed: "1.2.0" })).toBe(true);
  });

  it("dagelijks: hooguit één keer per dag, en niet halverwege weg", () => {
    const d = { ...base, reminder: "dagelijks" as const, versions: releases(1) };
    expect(shouldShowUpdate(d)).toBe(true);
    expect(shouldShowUpdate({ ...d, lastShownDay: "2026-11-30" })).toBe(false);
    expect(shouldShowUpdate({ ...d, lastShownDay: "2026-11-30", shownThisSession: true })).toBe(true);
    expect(shouldShowUpdate({ ...d, lastShownDay: "2026-11-29" })).toBe(true);
  });
});
