/**
 * Wachtrij voor wijzigingen zonder verbinding (R49). Alleen in de browser.
 *
 * Pagina's synchroniseren via Yjs en kunnen een onderbreking aan; borden en Mijn werk sturen elke wijziging los naar
 * de server. Valt de verbinding weg, dan bewaart deze wachtrij die wijzigingen (het scherm toont ze al) en probeert ze
 * opnieuw zodra er weer verbinding is. Elke wijziging heeft een sleutel: een nieuwere waarde voor hetzelfde veld
 * vervangt de oude in de wachtrij, zodat er nooit een oude waarde na een nieuwe aankomt.
 *
 * Weigert de server een wijziging (geen rechten, item weg), dan is dat geen verbindingsprobleem: die komt bij
 * "mislukt" en blijft zichtbaar met "Opnieuw proberen" en "Weggooien" (src/components/ConnectionBar.tsx).
 *
 * Echt offline werken (de app openen zonder verbinding) kan niet; de wachtrij leeft zolang het tabblad open is.
 */

export interface QueueJob {
  /** Wat er verandert, bijvoorbeeld `row:<id>:p:<veld>`. Dezelfde sleutel vervangt een eerdere wijziging. */
  key: string;
  /** Voor de melding: "Status van Banner". */
  label: string;
  run: () => Promise<unknown>;
}

type Entry = QueueJob & { tries: number; error?: string };

export interface QueueState {
  /** Volgens de browser, of omdat de laatste poging op het netwerk strandde. */
  online: boolean;
  pending: number;
  failed: { key: string; label: string; error: string }[];
  /** Net weer verbonden en alles staat erin: kort "Alles opgeslagen". */
  recovered: boolean;
}

const ROWS_CHANGED = "homebase:rows-changed";
const RETRY_MS = [2_000, 5_000, 10_000, 30_000];

let jobs: Entry[] = [];
let failed: Entry[] = [];
let online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
let recovered = false;
let flushing = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let recoveredTimer: ReturnType<typeof setTimeout> | null = null;
let snapshot: QueueState = { online, pending: 0, failed: [], recovered: false };
const listeners = new Set<() => void>();

function emit() {
  snapshot = { online, pending: jobs.length, failed: failed.map((f) => ({ key: f.key, label: f.label, error: f.error ?? "" })), recovered };
  for (const l of listeners) l();
}

export function subscribeQueue(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export const queueSnapshot = () => snapshot;
const SERVER_SNAPSHOT: QueueState = { online: true, pending: 0, failed: [], recovered: false };
export const queueServerSnapshot = () => SERVER_SNAPSHOT;

/**
 * Is dit een verbindingsfout (en geen weigering van de server)? Een serveractie zonder netwerk gooit een TypeError
 * ("Failed to fetch", "Load failed", "NetworkError"); een fout op de server komt als gewone Error terug.
 */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (e instanceof TypeError) return true;
  const m = e instanceof Error ? e.message : String(e);
  return /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(m);
}

/** Staan er nog wijzigingen in de wachtrij? Dan niet opnieuw laden: dat zou ze op het scherm terugdraaien. */
export const hasPending = () => jobs.length > 0;

/** Gaan nieuwe wijzigingen beter meteen in de wachtrij (offline, of er staat al iets in: de volgorde blijft goed)? */
export const shouldQueue = () => !online || jobs.length > 0;

/** Wijzigingen in de wachtrij zetten. Een bestaande wijziging met dezelfde sleutel wordt vervangen. */
export function enqueue(...add: QueueJob[]) {
  for (const job of add) {
    jobs = jobs.filter((j) => j.key !== job.key);
    failed = failed.filter((j) => j.key !== job.key);
    jobs.push({ ...job, tries: 0 });
  }
  recovered = false;
  emit();
  schedule(online ? 0 : RETRY_MS[0]);
}

/** Een nieuwere wijziging kwam er direct door: oude wijzigingen voor dezelfde sleutels zijn achterhaald. */
export function supersede(keys: string[]) {
  const set = new Set(keys);
  const before = jobs.length + failed.length;
  jobs = jobs.filter((j) => !set.has(j.key));
  failed = failed.filter((j) => !set.has(j.key));
  if (jobs.length + failed.length !== before) emit();
}

/**
 * Iets nieuws kreeg zijn echte id (F6, `optimistisch.ts`): wijzigingen die al klaarstonden voor het tijdelijke id
 * heten voortaan naar het echte, zodat een nieuwere waarde voor hetzelfde veld ze nog steeds vervangt.
 */
export function renameKeys(from: string, to: string) {
  // Precies dit id: "tijdelijk-a-1" is niet het begin van "tijdelijk-a-10".
  const exact = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![0-9a-z])", "gi");
  // Op de plek zelf: de wachtrij herkent een lopende wijziging aan het object.
  for (const e of [...jobs, ...failed]) e.key = e.key.replace(exact, to);
}

/**
 * Een wijziging versturen. Lukt het niet door de verbinding, dan gaat hij in de wachtrij en geeft dit `queued`.
 * Weigert de server, dan gooit dit de fout door (de aanroeper laat die zien).
 */
export async function attempt<T>(job: Omit<QueueJob, "run"> & { run: () => Promise<T> }): Promise<{ queued: true } | { queued: false; result: T }> {
  if (shouldQueue()) {
    enqueue(job);
    return { queued: true };
  }
  try {
    const result = await job.run();
    return { queued: false, result };
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    setOnline(false);
    enqueue(job);
    return { queued: true };
  }
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, ms);
}

function setOnline(v: boolean) {
  if (online === v) return;
  online = v;
  emit();
}

/** De wachtrij leegmaken, in volgorde. */
async function flush() {
  if (flushing || !jobs.length) return;
  flushing = true;
  let netFail = false;
  try {
    while (jobs.length) {
      const job = jobs[0];
      try {
        await job.run();
        jobs = jobs.filter((j) => j !== job);
        setOnline(true);
      } catch (e) {
        if (isNetworkError(e)) {
          job.tries++;
          netFail = true;
          setOnline(false);
          schedule(RETRY_MS[Math.min(job.tries - 1, RETRY_MS.length - 1)]);
          break;
        }
        jobs = jobs.filter((j) => j !== job);
        failed.push({ ...job, error: e instanceof Error && e.message ? e.message : "De server weigerde deze wijziging." });
      }
      emit();
    }
  } finally {
    flushing = false;
  }
  if (!netFail && !jobs.length) {
    recovered = failed.length === 0;
    emit();
    if (typeof window !== "undefined") window.dispatchEvent(new Event(ROWS_CHANGED));
    if (recoveredTimer) clearTimeout(recoveredTimer);
    recoveredTimer = setTimeout(() => {
      recovered = false;
      emit();
    }, 3_000);
  }
}

/** Iets anders merkte dat de verbinding weg is (bijvoorbeeld ophalen mislukte): de balk tonen. */
export function setOffline() {
  setOnline(false);
  // Af en toe kijken of hij terug is; zonder wachtrij gaat de balk weg bij het volgende gelukte ophalen.
  schedule(RETRY_MS[1]);
}

/** Het ophalen lukte weer: de balk mag weg. */
export function setOnlineAgain() {
  setOnline(true);
  if (jobs.length) schedule(0);
}

/** "Opnieuw proberen": mislukte en wachtende wijzigingen nu meteen. */
export function retryNow() {
  jobs = [...jobs, ...failed.map((f) => ({ ...f, tries: 0, error: undefined }))];
  failed = [];
  emit();
  schedule(0);
}

/** "Weggooien": mislukte wijzigingen vergeten en het scherm opnieuw laten laden. */
export function discardFailed() {
  failed = [];
  emit();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ROWS_CHANGED));
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    setOnline(true);
    schedule(0);
  });
  window.addEventListener("offline", () => setOnline(false));
  // Wegklikken met wijzigingen die nog niet aankwamen: eerst vragen.
  window.addEventListener("beforeunload", (e) => {
    if (jobs.length || failed.length) e.preventDefault();
  });
}

/** Alleen voor tests: alles terug naar het begin. */
export function resetQueueForTests() {
  jobs = [];
  failed = [];
  online = true;
  recovered = false;
  flushing = false;
  if (timer) clearTimeout(timer);
  timer = null;
  emit();
}

/** Alleen voor tests: wachten tot de wachtrij klaar is. */
export async function flushForTests() {
  if (timer) clearTimeout(timer);
  timer = null;
  await flush();
}
