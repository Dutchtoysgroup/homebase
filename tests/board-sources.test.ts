import { afterEach, describe, expect, it, vi } from "vitest";
import { getBlockDatabasesAction } from "@/app/actions";
import { loadBlockDatabase } from "@/components/editor/board-sources";
import type { DatabaseData } from "@/lib/databases";
import { MAX_DASHBOARD_BOARDS } from "@/lib/dashboard-model";

vi.mock("@/app/actions", () => ({ getBlockDatabasesAction: vi.fn() }));

function source(id: string): DatabaseData {
  return {
    id, title: id, schema: { properties: [], views: [] }, rows: [], related: {},
    people: [{ id: "a", name: "Ann" }], canEdit: false, canManage: false, canEditSchema: false,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("bronnen van dashboardblokken", () => {
  it("deelt de berekening per bord, respecteert het maximum en haalt na een wijziging opnieuw op", async () => {
    vi.useFakeTimers();
    const ids = Array.from({ length: MAX_DASHBOARD_BOARDS + 2 }, () => crypto.randomUUID());
    const action = vi.mocked(getBlockDatabasesAction).mockImplementation(async batch => batch.map(source).reverse());
    const blocks = Array.from({ length: 5 }, () => Promise.all(ids.map(loadBlockDatabase)));
    await vi.runAllTimersAsync();
    const data = await Promise.all(blocks);
    expect(action.mock.calls.map(([batch]) => batch.length)).toEqual([MAX_DASHBOARD_BOARDS, 2]);
    for (const block of data) {
      expect(block.map(d => d.id)).toEqual(ids);
      expect(block[0]).toBe(data[0]![0]);
      expect(block[0]?.names).toEqual({ a: "Ann" });
    }
    const next = loadBlockDatabase(ids[0]!);
    await vi.runAllTimersAsync();
    expect(await next).not.toBe(data[0]![0]);
    expect(action).toHaveBeenCalledTimes(3);
  });

  it("een ontbrekend bord heeft geen invloed op de andere blokken", async () => {
    vi.useFakeTimers();
    vi.mocked(getBlockDatabasesAction).mockResolvedValue([source("a")]);
    const results = Promise.allSettled(["a", "b", "A"].map(loadBlockDatabase));
    await vi.runAllTimersAsync();
    expect((await results).map(r => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect(getBlockDatabasesAction).toHaveBeenCalledWith(["a", "b"]);
  });
});
