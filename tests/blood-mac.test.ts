import { expect, test } from "vitest";
import { isBloodMac } from "@/lib/blood-mac";
import { desktopVersion } from "@/lib/desktop-login";

test("Blood voor Mac heeft eigen vensterknoppen zonder de Electron-aanmelding", () => {
  const agent = "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 HomebaseBlood/0.2.1 (darwin)";
  expect(isBloodMac(agent)).toBe(true);
  expect(desktopVersion(agent)).toBeNull();
});

test("een gewone browser en andere apps krijgen geen Mac-venster van Blood", () => {
  for (const agent of [null, "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15",
    "HomebaseDesktop/1.79.1 (darwin)", "HomebaseBlood/0.2.1 (win32)", "OtherHomebaseBlood/0.2.1 (darwin)"]) {
    expect(isBloodMac(agent)).toBe(false);
  }
});
