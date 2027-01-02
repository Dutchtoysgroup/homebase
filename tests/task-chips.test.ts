import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { taskChipsAction } from "@/app/actions";
import { getTaskChip, publishTaskChip, requestTaskChip, subscribeTaskChip } from "@/components/editor/task-chips";
import { MAX_TASK_CHIPS, type TaskChipInfo } from "@/lib/task-chip-model";

vi.mock("@/app/actions", () => ({ taskChipsAction: vi.fn() }));
const fetchChips = vi.mocked(taskChipsAction);
const stop: (() => void)[] = [];
let doc: EventTarget & { visibilityState: string };
const task = (id: string, done = false): TaskChipInfo => ({
  id, title: id, done, status: null, due: null, owners: [], database: { id: "bord", title: "Taken" }, editable: true,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", doc);
  fetchChips.mockImplementation(async ids => ids.map(id => task(id)));
});
afterEach(() => {
  for (const unsubscribe of stop.splice(0)) unsubscribe();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("ververst alleen open actiepunten en meldt alleen gewijzigde gegevens", async () => {
  const first = vi.fn(), second = vi.fn();
  const close = subscribeTaskChip("a", first);
  stop.push(subscribeTaskChip("a", second), subscribeTaskChip("b", vi.fn()));
  await vi.advanceTimersByTimeAsync(40);
  expect(fetchChips).toHaveBeenCalledWith(["a", "b"]);
  close();
  publishTaskChip(task("a", true));
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(2);
  stop.shift()!();
  expect(getTaskChip("a")).toBeUndefined();
  window.dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(40);
  expect(fetchChips).toHaveBeenLastCalledWith(["b"]);
  doc.visibilityState = "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetchChips).toHaveBeenCalledTimes(2);
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(40);
  expect(fetchChips).toHaveBeenCalledTimes(3);
  expect(fetchChips).toHaveBeenLastCalledWith(["b"]);
  stop.shift()!();
  expect(vi.getTimerCount()).toBe(0);
});

it("houdt zich aan de grens per aanvraag en gaat na een fout verder", async () => {
  fetchChips.mockRejectedValueOnce(new Error("tijdelijk niet beschikbaar"));
  for (let i = 0; i < MAX_TASK_CHIPS + 3; i++) stop.push(subscribeTaskChip(String(i), vi.fn()));
  await vi.advanceTimersByTimeAsync(40);
  expect(fetchChips.mock.calls.map(([ids]) => ids.length)).toEqual([MAX_TASK_CHIPS, 3]);
  expect(getTaskChip(String(MAX_TASK_CHIPS))).toBeDefined();
  expect(getTaskChip("0")).toBeUndefined();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(getTaskChip("0")).toEqual(task("0"));
});

it("negeert late antwoorden na sluiten, opnieuw openen en afvinken", async () => {
  let resolve!: (tasks: TaskChipInfo[]) => void;
  fetchChips.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  const close = subscribeTaskChip("a", vi.fn());
  const listener = vi.fn();
  stop.push(subscribeTaskChip("b", listener));
  await vi.advanceTimersByTimeAsync(40);
  close();
  stop.push(subscribeTaskChip("a", vi.fn()));
  publishTaskChip(task("b", true));
  resolve([task("a"), task("b")]);
  await vi.advanceTimersByTimeAsync(1);
  expect(getTaskChip("a")).toBeUndefined();
  expect(getTaskChip("b")).toEqual(task("b", true));
  fetchChips.mockResolvedValueOnce([task("a"), task("b", true)]);
  requestTaskChip("b");
  await vi.advanceTimersByTimeAsync(40);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(getTaskChip("a")).toEqual(task("a"));
});
