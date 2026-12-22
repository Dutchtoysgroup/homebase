import { describe, expect, it } from "vitest";
import { parseZoom, ZOOM_MAX, ZOOM_MIN } from "@/lib/desktop-zoom";

describe("parseZoom (#63)", () => {
  it("leest getypte percentages, ook met komma of procentteken", () => {
    expect(parseZoom("80")).toBe(80);
    expect(parseZoom(" 87,6 ")).toBe(88);
    expect(parseZoom("125%")).toBe(125);
    expect(parseZoom(75)).toBe(75);
  });
  it("houdt de zoom binnen de grenzen", () => {
    expect(parseZoom("10")).toBe(ZOOM_MIN);
    expect(parseZoom(900)).toBe(ZOOM_MAX);
  });
  it("negeert lege of onzinnige invoer", () => {
    expect(parseZoom("")).toBeNull();
    expect(parseZoom(null)).toBeNull();
    expect(parseZoom("abc")).toBeNull();
    expect(parseZoom(0)).toBeNull();
  });
});
