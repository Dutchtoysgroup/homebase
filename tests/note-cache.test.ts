import { expect, it } from "vitest";
import { createNoteCache } from "@/components/database/notes/note-cache";

const ready = (state: string | null) => ({ state, editable: false, updatedAt: "2026-12-01T10:00:00.000Z" });

it("retains recently used notes and limits entries with an empty body too", () => {
  const cache = createNoteCache(2, 20);
  cache.set("a", ready("one"));
  cache.set("b", ready(null));
  expect(cache.get("a")).toEqual(ready("one"));
  cache.set("c", ready(null));
  expect(cache.has("b")).toBe(false);
  expect(cache.has("a")).toBe(true);
});

it("counts replaced bodies once and returns oversized notes without retaining them", () => {
  const cache = createNoteCache(4, 8);
  cache.set("a", ready("aaaaaa"));
  cache.set("a", ready("aa"));
  cache.set("b", ready("bbbbbb"));
  expect(cache.has("a")).toBe(true);
  cache.set("c", ready("cc"));
  expect(cache.has("a")).toBe(false);
  expect(cache.set("d", ready("a".repeat(12)))).toEqual(ready("a".repeat(12)));
  expect(cache.has("d")).toBe(false);
  expect(cache.has("b")).toBe(true);
});

it("keeps edits on retries and rapid reopening until the last editor confirms", () => {
  const cache = createNoteCache(1, 4);
  const local = { state: "unsynced", editable: true };
  cache.set("a", ready("old"));
  const first = cache.beginSave("a");
  cache.set("a", local);
  const second = cache.beginSave("a");
  const newest = { state: "newest", editable: true };
  cache.set("a", newest);
  first();
  first();
  for (let i = 0; i < 1000; i++) cache.set(String(i), ready("text"));
  expect(cache.get("a")).toBe(newest);
  second();
  expect(cache.has("a")).toBe(false); // Opgeslagen en groter dan de limiet.
  expect(cache.has("999")).toBe(true);
});

it("limits saved edits without inventing timestamps, even when saves complete out of order", () => {
  const cache = createNoteCache(1, 20);
  const old = cache.beginSave("a");
  const latest = cache.beginSave("a");
  const state = { state: "tekst", editable: true };
  cache.set("a", state);
  latest();
  cache.set("b", ready("b"));
  expect(cache.get("a")).toBe(state);
  old();
  expect(cache.get("a")).toEqual(state);
  expect(cache.has("b")).toBe(false);
  cache.set("new", { state: null, editable: true });
  expect(cache.has("a")).toBe(false);
});
