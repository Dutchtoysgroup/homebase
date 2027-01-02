import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { visibleInterval, watchClock } from "@/lib/visible-interval";

let doc: EventTarget & { visibilityState: string };
beforeEach(() => {
  vi.useFakeTimers();
  doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function visible(show: boolean) {
  doc.visibilityState = show ? "visible" : "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
}

it("pauses periodic work in hidden windows and catches up once", () => {
  const update = vi.fn();
  const off = visibleInterval(2000, update);
  vi.advanceTimersByTime(1800);
  visible(false);
  vi.advanceTimersByTime(100);
  visible(true);
  vi.advanceTimersByTime(100);
  expect(update).toHaveBeenCalledTimes(1);
  visible(false);
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(60000);
  expect(update).toHaveBeenCalledTimes(1);
  visible(true);
  vi.advanceTimersByTime(0);
  expect(update).toHaveBeenCalledTimes(2);
  off();
  expect(vi.getTimerCount()).toBe(0);
});

it("coalesces focus and visibility events and detaches listeners on unmount", () => {
  visible(false);
  const poll = vi.fn();
  const focus = vi.fn();
  const off = visibleInterval(45000, poll, focus);
  vi.advanceTimersByTime(120000);
  expect(vi.getTimerCount()).toBe(0);
  visible(true);
  window.dispatchEvent(new Event("focus"));
  expect(focus).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(45000);
  expect(poll).toHaveBeenCalledTimes(1);
  off();
  vi.advanceTimersByTime(60000);
  visible(false);
  visible(true);
  window.dispatchEvent(new Event("focus"));
  expect(focus).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("shares one clock across many timers and stops it after the last subscriber", () => {
  const tick = vi.fn();
  const remove = Array.from({ length: 250 }, () => watchClock(() => tick()));
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(1000);
  expect(tick).toHaveBeenCalledTimes(250);
  visible(false);
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(60000);
  visible(true);
  vi.advanceTimersByTime(0);
  expect(tick).toHaveBeenCalledTimes(500);
  remove.forEach((off) => off());
  expect(vi.getTimerCount()).toBe(0);
});
