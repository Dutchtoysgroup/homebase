import { describe, expect, it } from "vitest";
import { bloodFits, osOf } from "@/lib/computer";

describe("voor wie Homebase Blood werkt", () => {
  it("herkent het besturingssysteem, en een iPad die zich Mac noemt", () => {
    expect(osOf("MacIntel", "Mozilla/5.0 (Macintosh)")).toBe("mac");
    expect(osOf("Win32", "Mozilla/5.0 (Windows NT 10.0)")).toBe("windows");
    expect(osOf("MacIntel", "Mozilla/5.0 (Macintosh)", 5)).toBe("other");
    expect(osOf("Linux armv8l", "Mozilla/5.0 (Linux; Android 16)")).toBe("other");
  });

  it("biedt hem niet aan op Intel of op macOS voor versie 15", () => {
    expect(bloodFits("mac", { architecture: "arm", platformVersion: "27.3.0" })).toBe(true);
    expect(bloodFits("mac", { architecture: "x86", platformVersion: "15.1.0" })).toBe(false);
    expect(bloodFits("mac", { architecture: "arm", platformVersion: "14.7.0" })).toBe(false);
    expect(bloodFits("mac", {})).toBeNull();
    expect(bloodFits("mac", {}, "ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro)")).toBeNull();
    expect(bloodFits("mac", {}, "ANGLE (Intel Inc., Intel Iris Plus Graphics)")).toBe(false);
    expect(bloodFits("mac", { platformVersion: "10.15.7" })).toBeNull();
    expect(bloodFits("windows", {})).toBe(true);
  });
});
