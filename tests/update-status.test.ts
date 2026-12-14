import { describe, expect, it } from "vitest";
import { updateStatusText } from "@/lib/update-status";

describe("updatestatus bij het versienummer (#46)", () => {
  it("zegt niets zolang er niets te melden is", () => {
    expect(updateStatusText(null, false)).toBeNull();
    expect(updateStatusText({ status: "idle" }, true)).toBeNull();
    expect(updateStatusText({ status: "checking" }, true)).toBeNull();
  });

  it("toont 'nieuwste versie' en een fout alleen na zelf controleren", () => {
    expect(updateStatusText({ status: "none", version: "1.61.0" }, false)).toBeNull();
    expect(updateStatusText({ status: "error", message: "net::ERR" }, false)).toBeNull();
    expect(updateStatusText({ status: "none", version: "1.61.0" }, true)).toContain("nieuwste versie");
    expect(updateStatusText({ status: "error", message: "net::ERR" }, true)).not.toContain("net::ERR");
  });

  it("toont downloaden en klaarstaan altijd, met het versienummer", () => {
    expect(updateStatusText({ status: "downloading", version: "1.61.0", percent: 42 }, false)).toBe("Versie 1.61.0 wordt gedownload (42%)…");
    expect(updateStatusText({ status: "available", version: "1.61.0" }, false)).toContain("(0%)");
    expect(updateStatusText({ status: "ready", version: "1.61.0" }, false)).toContain("Versie 1.61.0 staat klaar");
  });
});
