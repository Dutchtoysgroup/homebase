import { describe, expect, it } from "vitest";
import { describeFileValue, isFileValue, cleanValue, type Property } from "@/lib/db-model";

/** R43: werkbestanden staan in Box; op het item staat de link. */
describe("links in een bestandenveld", () => {
  const files = { id: "f", name: "Bestanden", type: "files" } as Property;

  it("accepteert uploads en https-links, en niets anders", () => {
    expect(isFileValue("0b9a3c8e-1111-4222-8333-944455556666/offerte.pdf")).toBe(true);
    expect(isFileValue("https://app.box.com/s/abc123")).toBe(true);
    expect(isFileValue("http://app.box.com/s/abc123")).toBe(false);
    expect(isFileValue("javascript:alert(1)")).toBe(false);
    expect(isFileValue("https://")).toBe(false);
    expect(cleanValue(files, ["https://app.box.com/folder/9", "onzin", "https://app.box.com/folder/9"])).toEqual(["https://app.box.com/folder/9"]);
  });

  it("geeft een leesbare naam", () => {
    expect(describeFileValue("0b9a3c8e-1111-4222-8333-944455556666/offerte.pdf")).toMatchObject({ name: "offerte.pdf", kind: "upload", href: "/api/files/0b9a3c8e-1111-4222-8333-944455556666" });
    expect(describeFileValue("https://voorbeeld.app.box.com/folder/123")).toMatchObject({ name: "Box-map", kind: "box" });
    expect(describeFileValue("https://app.box.com/s/xyz")).toMatchObject({ name: "Box-bestand", kind: "box" });
    expect(describeFileValue("https://exit.sharepoint.com/sites/m/Gedeelde%20documenten/Briefing.docx")).toMatchObject({ name: "Briefing.docx", kind: "sharepoint" });
    expect(describeFileValue("https://www.example.com/a/b.png")).toMatchObject({ name: "example.com/b.png", kind: "link" });
  });
});
