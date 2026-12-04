import { beforeEach, describe, expect, it } from "vitest";
import { attempt, discardFailed, enqueue, flushForTests, hasPending, isNetworkError, queueSnapshot, resetQueueForTests, retryNow, supersede } from "@/lib/sync-queue";

/** R49: de wachtrij voor wijzigingen zonder verbinding. */

const netError = () => new TypeError("Failed to fetch");

describe("wachtrij zonder verbinding", () => {
  beforeEach(() => resetQueueForTests());

  it("herkent een verbindingsfout", () => {
    expect(isNetworkError(netError())).toBe(true);
    expect(isNetworkError(new Error("Load failed"))).toBe(true);
    expect(isNetworkError(new Error("Je hebt geen bewerkrecht."))).toBe(false);
  });

  it("geen verbinding: de wijziging wacht en gaat later alsnog", async () => {
    let up = false;
    const done: string[] = [];
    const run = (v: string) => async () => {
      if (!up) throw netError();
      done.push(v);
    };
    const a = await attempt({ key: "row:1:p:status", label: "Status", run: run("a") });
    expect(a.queued).toBe(true);
    expect(queueSnapshot()).toMatchObject({ online: false, pending: 1 });
    // Een nieuwere waarde voor hetzelfde veld vervangt de oude; een ander veld komt erachter.
    enqueue({ key: "row:1:p:status", label: "Status", run: run("b") });
    enqueue({ key: "row:1:title", label: "Naam", run: run("c") });
    expect(queueSnapshot().pending).toBe(2);
    await flushForTests();
    expect(done).toEqual([]);
    up = true;
    await flushForTests();
    expect(done).toEqual(["b", "c"]);
    expect(queueSnapshot()).toMatchObject({ online: true, pending: 0, recovered: true });
    expect(hasPending()).toBe(false);
  });

  it("de server weigert: zichtbaar als mislukt, met opnieuw proberen en weggooien", async () => {
    let allowed = false;
    enqueue({ key: "row:2:delete", label: "Banner verwijderen", run: async () => { if (!allowed) throw new Error("Geen rechten."); } });
    await flushForTests();
    expect(queueSnapshot().failed).toEqual([{ key: "row:2:delete", label: "Banner verwijderen", error: "Geen rechten." }]);
    allowed = true;
    retryNow();
    await flushForTests();
    expect(queueSnapshot().failed).toEqual([]);
    enqueue({ key: "x", label: "X", run: async () => { throw new Error("Nee."); } });
    await flushForTests();
    discardFailed();
    expect(queueSnapshot().failed).toEqual([]);
  });

  it("een directe nieuwere wijziging maakt een wachtende achterhaald", () => {
    enqueue({ key: "row:3:p:a", label: "A", run: async () => {} });
    supersede(["row:3:p:a"]);
    expect(queueSnapshot().pending).toBe(0);
  });

  it("met verbinding: gewoon versturen, en een weigering gooit door", async () => {
    expect(await attempt({ key: "k", label: "K", run: async () => 42 })).toEqual({ queued: false, result: 42 });
    await expect(attempt({ key: "k", label: "K", run: async () => { throw new Error("Nee."); } })).rejects.toThrow("Nee.");
  });
});
