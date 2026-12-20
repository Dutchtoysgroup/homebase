import { beforeEach, describe, expect, it } from "vitest";
import {
  isTempId,
  onTempSettled,
  realId,
  resetOptimisticForTests,
  runOptimistic,
  stableKey,
  swapId,
  tempIdsIn,
  whenReal,
  withRealId,
  withRealIds,
  type Notify,
} from "@/lib/optimistisch";
import { attempt, enqueue, flushForTests, queueSnapshot, resetQueueForTests } from "@/lib/sync-queue";

/** F6: snelheid zonder spinners. Het pure deel: tijdelijke id's, volgorde, terugzetten en Opnieuw. */

type Item = { id: string; title: string; parent?: string[] };

/** Een klein scherm met een lijst, zoals een bord: alles wat de actie doet, is hier te zien. */
function screen() {
  let items: Item[] = [];
  return {
    get items() {
      return items;
    },
    add: (item: Item) => void (items = [...items, item]),
    remove: (id: string) => void (items = items.filter((x) => x.id !== id)),
    replace: (from: string, to: Item) => void (items = items.map((x) => (x.id === from ? { ...x, ...to } : swapId(x, from, to.id)))),
  };
}

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("optimistisch maken met een tijdelijk id", () => {
  let notes: { error: string | null; retry: () => void }[];
  const notify: Notify = (error, retry) => void notes.push({ error, retry });

  beforeEach(() => {
    resetOptimisticForTests();
    resetQueueForTests();
    notes = [];
  });

  it("toont het nieuwe ding meteen en vervangt daarna het tijdelijke id, ook in verwijzingen", async () => {
    const s = screen();
    const server = deferred<{ id: string }>();
    const swaps: [string, string | null][] = [];
    onTempSettled((temp, real) => swaps.push([temp, real]));
    let tempSeen = "";
    const done = runOptimistic(
      {
        create: true,
        apply: (temp) => {
          tempSeen = temp;
          s.add({ id: temp, title: "Banner" });
        },
        send: () => server.promise,
        idOf: (r) => r.id,
        commit: (r, temp) => s.replace(temp, { id: r.id, title: "Banner" }),
        revert: (temp) => s.remove(temp),
      },
      notify,
    );
    // Meteen zichtbaar, met een tijdelijk id dat geen uuid is.
    expect(s.items).toHaveLength(1);
    expect(isTempId(s.items[0].id)).toBe(true);
    // Een subitem onder het nieuwe item, gemaakt voordat de server antwoordde.
    s.add({ id: "sub", title: "Sub", parent: [tempSeen] });
    const opened = whenReal(tempSeen);

    server.resolve({ id: "echt-1" });
    const outcome = await done;
    expect(outcome).toMatchObject({ ok: true, id: "echt-1" });
    expect(s.items.map((x) => x.id)).toEqual(["echt-1", "sub"]);
    expect(s.items[1].parent).toEqual(["echt-1"]);
    expect(await opened).toBe("echt-1");
    expect(realId(tempSeen)).toBe("echt-1");
    // De rij houdt zijn sleutel, zodat hij niet opnieuw opbouwt.
    expect(stableKey("echt-1")).toBe(tempSeen);
    expect(swaps).toEqual([[tempSeen, "echt-1"]]);
    expect(notes).toEqual([]);
  });

  it("wijzigingen voor een tijdelijk id wachten op het echte id en gaan in volgorde", async () => {
    const server = deferred<{ id: string }>();
    const sent: string[] = [];
    let temp = "";
    void runOptimistic(
      { create: true, apply: (t) => void (temp = t), send: () => server.promise, idOf: (r) => r.id, revert: () => {} },
      notify,
    );
    const slow = deferred<void>();
    const a = withRealId(temp, async (id) => {
      await slow.promise;
      sent.push(`naam ${id}`);
    });
    const b = withRealId(temp, (id) => void sent.push(`status ${id}`));
    await tick();
    expect(sent).toEqual([]);
    server.resolve({ id: "echt-2" });
    await tick();
    // De tweede wacht ook op de eerste, ook al is die trager.
    expect(sent).toEqual([]);
    slow.resolve();
    await Promise.all([a, b]);
    expect(sent).toEqual(["naam echt-2", "status echt-2"]);
    // Een gewoon id gaat meteen.
    expect(await withRealId("gewoon", (id) => id)).toBe("gewoon");
  });

  it("tijdelijke id's in wat je verstuurt, worden vervangen; bij een mislukt ding verstuur je niets", async () => {
    const ok = deferred<{ id: string }>();
    const bad = deferred<{ id: string }>();
    let t1 = "";
    let t2 = "";
    void runOptimistic({ create: true, apply: (t) => void (t1 = t), send: () => ok.promise, idOf: (r) => r.id, revert: () => {} }, notify);
    void runOptimistic({ create: true, apply: (t) => void (t2 = t), send: () => bad.promise, idOf: (r) => r.id, revert: () => {} }, notify);
    expect(tempIdsIn({ props: { p: [t1] }, href: `/p/${t2}` })).toEqual([t1, t2]);
    const input = withRealIds({ props: { parent: [t1] }, title: "Sub" });
    ok.resolve({ id: "echt-3" });
    expect(await input).toEqual({ props: { parent: ["echt-3"] }, title: "Sub" });

    const lost = withRealIds({ props: { parent: [t2] } });
    const edit = withRealId(t2, () => "verstuurd");
    bad.reject(new Error("Geen rechten"));
    expect(await lost).toBeNull();
    expect(await edit).toBeUndefined();
  });

  it("een tijdelijk id lijkt niet op een ander: -1 is niet -10", () => {
    const a = "tijdelijk-abc-1";
    const b = "tijdelijk-abc-10";
    expect(swapId({ list: [a, b], text: `${b} en ${a}` }, a, "x")).toEqual({ list: ["x", b], text: `${b} en x` });
    expect(swapId({ [a]: 1 }, a, "x")).toEqual({ x: 1 });
    // Een gewoon id alleen als hele waarde.
    expect(swapId(["ab", "abc"], "ab", "z")).toEqual(["z", "abc"]);
  });

  it("mislukt het, dan springt het terug met een melding; Opnieuw doet precies hetzelfde nog een keer", async () => {
    const s = screen();
    let calls = 0;
    let fail = true;
    const sent: string[] = [];
    const outcome = await runOptimistic(
      {
        create: true,
        apply: (temp) => s.add({ id: temp, title: "Banner" }),
        send: async (temp) => {
          calls++;
          sent.push(temp);
          if (fail) throw new Error("De server is even weg");
          return { id: "echt-4" };
        },
        idOf: (r) => r.id,
        commit: (r, temp) => s.replace(temp, { id: r.id, title: "Banner" }),
        revert: (temp) => s.remove(temp),
      },
      notify,
    );
    // Wat de server gooit, is geen tekst voor de gebruiker: alleen "Niet opgeslagen".
    expect(outcome).toEqual({ ok: false, error: null });
    expect(s.items).toEqual([]);
    expect(notes).toHaveLength(1);
    expect(notes[0].error).toBeNull();

    fail = false;
    notes[0].retry();
    // Opnieuw: weer meteen zichtbaar, met een nieuw tijdelijk id.
    expect(s.items).toHaveLength(1);
    expect(isTempId(s.items[0].id)).toBe(true);
    await tick();
    expect(calls).toBe(2);
    expect(sent[0]).not.toBe(sent[1]);
    expect(s.items).toEqual([{ id: "echt-4", title: "Banner" }]);
    expect(notes).toHaveLength(1);
  });

  it("een antwoord als { ok: false } is ook een fout", async () => {
    let archived = false;
    const outcome = await runOptimistic(
      {
        apply: () => void (archived = true),
        send: async () => ({ ok: false as const, error: "Dit item is weg." }),
        failure: (r) => !r.ok && r.error,
        revert: () => void (archived = false),
      },
      notify,
    );
    expect(outcome).toMatchObject({ ok: false, error: "Dit item is weg." });
    expect(archived).toBe(false);
    expect(notes.map((n) => n.error)).toEqual(["Dit item is weg."]);
  });

  it("met een sleutel beslist de nieuwste: een oudere fout zet niets terug", async () => {
    let value = "a";
    const first = deferred<void>();
    const set = (to: string, server: Promise<void>, before: string) =>
      runOptimistic({ key: "row:1:status", apply: () => void (value = to), send: () => server, revert: () => void (value = before) }, notify);
    const one = set("b", first.promise, "a");
    const two = set("c", Promise.resolve(), "b");
    expect(value).toBe("c");
    await two;
    first.reject(new Error("weg"));
    expect(await one).toMatchObject({ ok: false, stale: true });
    expect(value).toBe("c");
    expect(notes).toEqual([]);
  });

  it("zonder verbinding wacht het in de wachtrij en blijft het staan; daarna alsnog het echte id", async () => {
    const s = screen();
    let online = false;
    const done = runOptimistic(
      {
        create: true,
        queue: { key: "nieuw:1", label: "Nieuw item" },
        apply: (temp) => s.add({ id: temp, title: "Offline" }),
        send: async () => {
          if (!online) throw new TypeError("Failed to fetch");
          return { id: "echt-5" };
        },
        idOf: (r) => r.id,
        commit: (r, temp) => s.replace(temp, { id: r.id, title: "Offline" }),
        revert: (temp) => s.remove(temp),
      },
      notify,
    );
    await tick();
    expect(queueSnapshot()).toMatchObject({ online: false, pending: 1 });
    expect(s.items).toHaveLength(1);
    expect(notes).toEqual([]);
    online = true;
    await flushForTests();
    expect(await done).toMatchObject({ ok: true, id: "echt-5" });
    expect(s.items[0].id).toBe("echt-5");
    expect(queueSnapshot().failed).toEqual([]);
  });

  it("weigert de server iets uit de wachtrij, dan springt het terug en staat het niet ook nog als mislukt in de balk", async () => {
    const s = screen();
    let online = false;
    const done = runOptimistic(
      {
        create: true,
        queue: { key: "nieuw:2", label: "Nieuw item" },
        apply: (temp) => s.add({ id: temp, title: "Geweigerd" }),
        send: async () => {
          if (!online) throw new TypeError("Failed to fetch");
          throw new Error("Je hebt geen bewerkrecht.");
        },
        idOf: (r: { id: string }) => r.id,
        revert: (temp) => s.remove(temp),
      },
      notify,
    );
    await tick();
    online = true;
    await flushForTests();
    expect(await done).toMatchObject({ ok: false, error: null });
    expect(s.items).toEqual([]);
    expect(notes).toHaveLength(1);
    expect(queueSnapshot().failed).toEqual([]);
  });

  it("een wijziging in de wachtrij voor een tijdelijk id heet daarna naar het echte id", async () => {
    const server = deferred<{ id: string }>();
    let temp = "";
    void runOptimistic({ create: true, apply: (t) => void (temp = t), send: () => server.promise, idOf: (r) => r.id, revert: () => {} }, notify);
    const sent: string[] = [];
    let online = false;
    await attempt({
      key: `row:${temp}:title`,
      label: "Naam",
      run: async () => {
        if (!online) throw new TypeError("Failed to fetch");
        await withRealId(temp, (id) => void sent.push(`oud ${id}`));
      },
    });
    expect(queueSnapshot().pending).toBe(1);
    server.resolve({ id: "echt-6" });
    await tick();
    // Een nieuwere naam voor hetzelfde item vervangt de oude in de wachtrij.
    enqueue({ key: "row:echt-6:title", label: "Naam", run: async () => void sent.push("nieuw echt-6") });
    expect(queueSnapshot().pending).toBe(1);
    online = true;
    await flushForTests();
    expect(sent).toEqual(["nieuw echt-6"]);
  });
});
