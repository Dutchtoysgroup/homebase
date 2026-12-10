/**
 * Wachtrij voor het opslaan van editorwijzigingen (R29): wijzigingen bundelen en na een korte pauze in één keer
 * versturen. Los van React, zodat hij te testen is en blijft werken nadat de editor sluit.
 *
 * Waarom apart (bug #34, "notities worden niet goed bewaard"): wisselde je van notitie terwijl er net een opslag liep,
 * dan bleven de laatste wijzigingen in de wachtrij hangen en gingen ze nooit naar de server. De browser had ze wel
 * (de notitielijst bewaart de laatste stand), dus het leek goed, tot je de pagina opnieuw laadde. Nu geldt: wie
 * `flush()` vraagt terwijl er al iets onderweg is, krijgt direct daarna een tweede ronde; niets blijft liggen.
 */
export type SaveState = "opgeslagen" | "bezig" | "fout";

export interface SaveQueueOptions<T> {
  /** Verstuur een bundel; gooit bij een fout (dan blijft de bundel in de wachtrij). */
  send: (batch: T[]) => Promise<void>;
  /** Pauze na de laatste wijziging voordat hij verstuurt. */
  delayMs: number;
  /** Opnieuw proberen na een fout. */
  retryMs: number;
  onState?: (state: SaveState) => void;
  /** Bij een fout: true = niet opnieuw proberen (bv. de pagina herlaadt voor een nieuwe versie). */
  onError?: (error: unknown) => boolean;
}

export interface SaveQueue<T> {
  /** Een wijziging erbij; verstuurt na de pauze. */
  push(item: T): void;
  /** Nu versturen (ook bij sluiten). Loopt er al een opslag, dan volgt er direct daarna nog één. */
  flush(): Promise<void>;
  /** Alles wat nog niet verstuurd is eruit halen (om het elders te bewaren); de wachtrij is daarna leeg. */
  take(): T[];
  /** Hoeveel er nog wacht (inclusief wat nu onderweg is). */
  readonly size: number;
}

export function createSaveQueue<T>(opts: SaveQueueOptions<T>): SaveQueue<T> {
  let pending: T[] = [];
  let sending: T[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busy: Promise<void> | null = null;
  let again = false;

  const schedule = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, ms);
  };

  /** Eén ronde versturen; false bij een fout (dan staat er een nieuwe poging klaar, of stopt het). */
  async function run(): Promise<boolean> {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    sending = pending;
    pending = [];
    opts.onState?.("bezig");
    try {
      await opts.send(sending);
    } catch (e) {
      pending = [...sending, ...pending];
      sending = [];
      if (!opts.onError?.(e)) {
        opts.onState?.("fout");
        schedule(opts.retryMs);
      }
      return false;
    }
    sending = [];
    if (!pending.length) opts.onState?.("opgeslagen");
    else if (!again && !timer) schedule(opts.delayMs);
    return true;
  }

  async function flush(): Promise<void> {
    if (busy) {
      // Er loopt al een opslag: direct daarna nog een ronde voor wat er sindsdien bij kwam.
      again = true;
      return busy;
    }
    if (!pending.length) return;
    busy = (async () => {
      try {
        let ok: boolean;
        do {
          again = false;
          ok = await run();
        } while (ok && again && pending.length);
      } finally {
        busy = null;
      }
    })();
    return busy;
  }

  return {
    push(item) {
      pending.push(item);
      opts.onState?.("bezig");
      schedule(opts.delayMs);
    },
    flush,
    take() {
      const out = pending;
      pending = [];
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      return out;
    },
    get size() {
      return pending.length + sending.length;
    },
  };
}
