/**
 * Inloggen via de gewone browser (vanaf 1.5.0). Het venster van de app heeft een eigen cookie-opslag; wie in de
 * browser al in Homebase of op het EXIT-dashboard is ingelogd, hoeft zo niet opnieuw in te loggen.
 *
 *   1. De app maakt een PKCE-verifier (alleen in dit proces) en een state, en luistert op 127.0.0.1 op een
 *      willekeurige poort.
 *   2. De browser opent <HOME>/desktop/login?poort=…&state=…&challenge=SHA256(verifier) en logt daar in zoals altijd.
 *   3. Homebase stuurt de browser terug naar http://127.0.0.1:<poort>/homebase-login?code=…&state=…
 *   4. De app controleert de state en wisselt de code in het eigen venster in (POST /desktop/login/inwisselen, met de
 *      verifier). De inlogcookie komt zo in de cookie-opslag van de app; het sessietoken staat nooit in een adres.
 *   5. De browser gaat naar <HOME>/desktop/login/klaar: "Je bent ingelogd in de Homebase-app".
 *
 * Waarom een poort op 127.0.0.1 en niet homebase:// voor de code: geen vraag "App openen?" in de browser, het werkt ook
 * in de ontwikkel-app, en de code komt altijd bij precies dit exemplaar aan (RFC 8252 §7.3). Zie ook
 * src/lib/desktop-login.ts in de web-app.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

const LOOPBACK_PATH = "/homebase-login";
const WAIT_MS = 10 * 60 * 1000;

export type BrowserLoginDeps = {
  home: string;
  /** Opent een adres in de standaardbrowser. */
  openExternal: (url: string) => void;
  /** Wisselt de code in het venster in; true als de app daarna is ingelogd. */
  exchange: (code: string, verifier: string) => Promise<boolean>;
  /** Haalt de app naar voren. */
  focus: () => void;
  /** Query voor de klaar-pagina als het lukt (bijvoorbeeld app=1 om een knop naar de app te tonen). */
  doneQuery: () => string;
  /** Vanaf 1.49.0: "microsoft" = in de browser meteen naar de aanmelding van Microsoft (als je daar nog niet bent ingelogd). */
  via?: "microsoft";
};

type Pending = { server: http.Server; port: number; state: string; verifier: string; url: string; timer: NodeJS.Timeout };
let pending: Pending | null = null;

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function stop() {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.server.close();
  pending = null;
}

/** Start het inloggen via de browser, of opent de browser opnieuw voor een inlog die al loopt. */
export async function startBrowserLogin(deps: BrowserLoginDeps): Promise<{ ok: boolean; message?: string }> {
  if (pending) {
    deps.openExternal(pending.url);
    return { ok: true };
  }
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(24).toString("base64url");

  const server = http.createServer((req, res) => void handle(deps, req, res));
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve()); // alleen de eigen computer, nooit het netwerk
    });
  } catch (e) {
    console.warn("Inloggen via de browser: kon niet luisteren op 127.0.0.1", e);
    return { ok: false, message: "De app kon het inloggen via de browser niet starten." };
  }
  const port = (server.address() as AddressInfo).port;
  const url = `${deps.home}/desktop/login?${new URLSearchParams({ poort: String(port), state, challenge, ...(deps.via ? { via: deps.via } : {}) })}`;
  pending = { server, port, state, verifier, url, timer: setTimeout(stop, WAIT_MS) };
  deps.openExternal(url);
  return { ok: true };
}

async function handle(deps: BrowserLoginDeps, req: http.IncomingMessage, res: http.ServerResponse) {
  const p = pending;
  const send = (status: number, location?: string) => {
    res.writeHead(status, { ...(location ? { Location: location } : {}), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Type": "text/plain; charset=utf-8" });
    res.end(status === 404 ? "Niet gevonden" : "");
  };
  // Alleen ons eigen adres (tegen DNS-rebinding: een website die een eigen domeinnaam naar 127.0.0.1 laat wijzen).
  if (!p || req.method !== "GET" || req.headers.host !== `127.0.0.1:${p.port}`) return send(404);
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${p.port}`);
  if (url.pathname !== LOOPBACK_PATH) return send(404);

  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  // Een verzoek dat niet bij deze inlog hoort, stopt de echte inlog niet.
  if (!code || !same(state, p.state)) return send(303, `${deps.home}/desktop/login/klaar?fout=state`);

  stop(); // eenmalig: verder luisteren is niet nodig
  let ok = false;
  try {
    ok = await deps.exchange(code, p.verifier);
  } catch (e) {
    console.warn("Inloggen via de browser: inwisselen mislukt", e);
  }
  send(303, `${deps.home}/desktop/login/klaar?${ok ? deps.doneQuery() : "fout=app"}`);
  deps.focus();
}
