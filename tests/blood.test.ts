import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { loadBlood } from "@/lib/blood";

it("loads the shipped Blood module, resolves workspace pages and limits zoom", async () => {
  const bytes = new Uint8Array(readFileSync("public/blood/homebase.wasm"));
  const { paths, zoom } = await loadBlood(bytes.buffer);
  expect(paths).toEqual(["/mijn-werk", "/inbox", "/borden", "/notities", "/focus", "/instellingen"]);
  expect(zoom(1, 1)).toBe(1.1);
  expect(zoom(1.1, 0)).toBe(1);
  expect(zoom(0.5, -1)).toBe(0.5);
  expect(zoom(2, 1)).toBe(2);
});
