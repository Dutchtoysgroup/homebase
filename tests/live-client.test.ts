import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveConnected, watchDatabase, watchPlacements } from "@/components/database/live-client";

const streams: FakeStream[] = [];
class FakeStream extends EventTarget {
  static CLOSED = 2;
  readyState = 1;
  constructor(readonly url: string) { super(); streams.push(this); }
  close() { this.readyState = FakeStream.CLOSED; }
  send(event: string, data: string) { this.dispatchEvent(new MessageEvent(event, { data })); }
}

const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
function visible(show: boolean) {
  doc.visibilityState = show ? "visible" : "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", FakeStream);
  vi.stubGlobal("document", doc);
  streams.length = 0;
  visible(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("pauses a hidden stream, discards late events and synchronizes on reconnect", () => {
  const change = vi.fn();
  const placement = vi.fn();
  const stop = watchDatabase("a", change);
  const stopPlacements = watchPlacements("a", placement);
  try {
    vi.advanceTimersByTime(51);
    const first = streams[0]!;
    first.send("ready", "a");
    expect(liveConnected("a")).toBe(true);
    first.send("change", "a");
    expect(change).toHaveBeenCalledTimes(1);
    visible(false);
    first.send("change", "a");
    vi.advanceTimersByTime(500);
    visible(true);
    vi.advanceTimersByTime(100);
    expect(streams).toHaveLength(1);
    expect(change).toHaveBeenCalledTimes(2);
    expect(placement).toHaveBeenCalledTimes(1);
    visible(false);
    vi.advanceTimersByTime(20000);
    expect(first.readyState).toBe(FakeStream.CLOSED);
    expect(liveConnected("a")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    visible(true);
    vi.advanceTimersByTime(100);
    expect(streams).toHaveLength(2);
    first.send("change", "a");
    expect(change).toHaveBeenCalledTimes(2);
    streams[1]!.send("ready", "a");
    expect(change).toHaveBeenCalledTimes(3);
    expect(placement).toHaveBeenCalledTimes(2);
    expect(liveConnected("a")).toBe(true);
  } finally { stop(); stopPlacements(); }
  expect(liveConnected("a")).toBe(false);
  expect(streams.at(-1)?.readyState).toBe(FakeStream.CLOSED);
  expect(vi.getTimerCount()).toBe(0);
});

it("does not start connections in the background or restart after the last subscription", () => {
  visible(false);
  const stop = watchDatabase("a", vi.fn());
  vi.advanceTimersByTime(60000);
  expect(streams).toHaveLength(0);
  visible(true);
  stop();
  visible(false);
  visible(true);
  vi.advanceTimersByTime(60000);
  expect(streams).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});
