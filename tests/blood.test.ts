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

it("keeps the web module self-contained and within one WebAssembly memory page", async () => {
  const wasm = new Uint8Array(readFileSync("public/blood/homebase.wasm"));
  const module = await WebAssembly.compile(wasm);
  expect(WebAssembly.Module.imports(module)).toEqual([]);
  expect(WebAssembly.Module.exports(module).map(e => e.name).sort()).toEqual(["__wasm_call_ctors", "hb_path", "hb_zoom", "memory"]);
  const instance = await WebAssembly.instantiate(module);
  const { memory, __wasm_call_ctors: init, hb_path: path } = instance.exports;
  (init as CallableFunction)();
  const pages = memory as WebAssembly.Memory;
  expect(pages.buffer.byteLength).toBe(65536);
  const first = (path as CallableFunction)(0);
  for (let i = 0; i < 10000; i++) (path as CallableFunction)(i % 6);
  expect((path as CallableFunction)(0)).toBe(first);
  expect(pages.buffer.byteLength).toBe(65536);
});
