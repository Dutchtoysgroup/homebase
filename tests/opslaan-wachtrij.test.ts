import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSaveQueue } from "@/lib/save-queue";

/**
 * Bug #34 ("notities worden niet goed bewaard"): wisselde je van notitie terwijl er net een opslag liep, dan bleven de
 * laatste wijzigingen in de wachtrij hangen en kwamen ze nooit op de server.
 */
describe("opslaan van editorwijzigingen", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Een server die pas antwoordt als de test dat zegt. */
  function slowServer() {
    const sent: string[][] = [];
    const waiting: (() => void)[] = [];
    const send = (batch: string[]) =>
      new Promise<void>((resolve) => {
        sent.push(batch);
        waiting.push(resolve);
      });
    const answer = async () => {
      waiting.shift()?.();
      await vi.advanceTimersByTimeAsync(0);
    };
    return { sent, send, answer };
  }

  it("bundelt wijzigingen en verstuurt ze na de pauze", async () => {
    const server = slowServer();
    const q = createSaveQueue({ send: server.send, delayMs: 700, retryMs: 5000 });
    q.push("a");
    q.push("b");
    await vi.advanceTimersByTimeAsync(699);
    expect(server.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.sent).toEqual([["a", "b"]]);
    await server.answer();
    expect(q.size).toBe(0);
  });

  it("verstuurt bij sluiten ook wat erbij kwam terwijl er al een opslag liep", async () => {
    const server = slowServer();
    const states: string[] = [];
    const q = createSaveQueue({ send: server.send, delayMs: 700, retryMs: 5000, onState: (s) => states.push(s) });
    q.push("eerste");
    await vi.advanceTimersByTimeAsync(700);
    expect(server.sent).toEqual([["eerste"]]);
    // Verder typen terwijl de eerste opslag nog onderweg is, en dan meteen naar een andere notitie.
    q.push("laatste");
    void q.flush();
    await server.answer();
    expect(server.sent).toEqual([["eerste"], ["laatste"]]);
    await server.answer();
    expect(q.size).toBe(0);
    expect(states.at(-1)).toBe("opgeslagen");
  });

  it("probeert het na een fout opnieuw, met de wijzigingen in de goede volgorde", async () => {
    let fail = true;
    const sent: string[][] = [];
    const states: string[] = [];
    const q = createSaveQueue<string>({
      delayMs: 700,
      retryMs: 5000,
      onState: (s) => states.push(s),
      send: async (batch) => {
        sent.push(batch);
        if (fail) throw new Error("netwerk weg");
      },
    });
    q.push("a");
    await vi.advanceTimersByTimeAsync(700);
    expect(states.at(-1)).toBe("fout");
    q.push("b");
    fail = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.at(-1)).toEqual(["a", "b"]);
    expect(q.size).toBe(0);
    expect(states.at(-1)).toBe("opgeslagen");
  });

  it("stopt als de pagina herlaadt, en geeft de wijzigingen dan mee", async () => {
    const q = createSaveQueue<string>({
      delayMs: 700,
      retryMs: 5000,
      send: async () => {
        throw new Error("nieuwe versie");
      },
      onError: () => true,
    });
    q.push("a");
    await vi.advanceTimersByTimeAsync(700);
    expect(q.take()).toEqual(["a"]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(q.size).toBe(0);
  });
});
